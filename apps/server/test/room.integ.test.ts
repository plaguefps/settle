// oxlint-disable effecttsgo/unstable-api-usage -- the suite talks to the stack through effect/http and builds room paths from effect/http-api.
import * as Test from "@alchemy.run/test/Vitest"
import { NodeSocket } from "@effect/platform-node"
import { type SeatId } from "@settle/game-engine"
import {
	AccountsApi,
	type ClaimSeat,
	ClaimedSeat,
	ClientFrame,
	type ClientMessage,
	CreatedRoom,
	removedClose,
	RoomRefusal,
	type RoomSnapshot,
	roomPaths,
	RoomsApi,
	ServerFrame,
	type ServerMessage,
	standardSettings,
	type Submit,
} from "@settle/protocol"
import * as Alchemy from "alchemy"
import { Array, Effect, identity, Option, Predicate, Schedule, Schema, String as Str } from "effect"
import { HttpApiClient } from "effect/http-api"
import * as Cookies from "effect/http/Cookies"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Url from "effect/http/Url"
import { expect } from "vite-plus/test"
import Stack, { providers } from "../../../infra/alchemy.run"

const { test, beforeAll, afterAll, deploy, destroy } = Test.make({ providers, dev: true })

const stack = beforeAll(deploy(Stack))

afterAll(destroy({ stackName: Stack.stackName, providers, state: Alchemy.localState() }))

const paths = HttpApiClient.urlBuilder(RoomsApi)

const claimPath = (code: CreatedRoom["code"]) => paths.rooms.claim({ params: { code } })

const decodeFrame = Schema.decodeUnknownSync(ServerFrame)

const encodeMessage = Schema.encodeSync(ClientFrame)

interface Seat {
	readonly seat: SeatId
	readonly socket: WebSocket
	readonly frames: Array<{ readonly text: string; readonly message: ServerMessage }>
	/** The close the socket received, once it has. */
	readonly closes: Array<{ readonly code: number; readonly reason: string }>
}

const occurrences = (text: string, needle: string) => Str.split(needle)(text).length - 1

/** Posts to the site origin and returns the decoded body with the seat cookie it set. */
const post = <A, I>(
	origin: string,
	path: string,
	schema: Schema.Codec<A, I>,
	body: ClaimSeat | Record<string, never>,
	cookie = "",
) =>
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient

		const response = yield* client.execute(
			HttpClientRequest.post(`${origin}${path}`).pipe(
				HttpClientRequest.setHeader("Origin", origin),
				HttpClientRequest.setHeader("Cookie", cookie),
				HttpClientRequest.bodyJsonUnsafe(body),
			),
		)

		const decoded = yield* HttpClientResponse.schemaBodyJson(schema)(response)

		return { body: decoded, cookie: Cookies.toCookieHeader(response.cookies) }
	}).pipe(Effect.provide(FetchHttpClient.layer), Effect.orDie)

const connect = (origin: string, code: CreatedRoom["code"], seat: SeatId, cookie: string) =>
	Effect.callback<Seat>(resume => {
		const url = `${Str.replace(/^http/, "ws")(origin)}${roomPaths.socket(code)}`

		// Node's WebSocket takes request headers in its second argument, which DOM typings omit.
		const socket: WebSocket = Reflect.construct(WebSocket, [
			url,
			{ headers: { Origin: origin, Cookie: cookie } },
		])

		const frames: Seat["frames"] = []
		const closes: Seat["closes"] = []

		socket.addEventListener("message", event => {
			const text = String(event.data)
			frames.push({ text, message: decodeFrame(text) })
		})

		socket.addEventListener("close", event =>
			closes.push({ code: event.code, reason: event.reason }),
		)

		socket.addEventListener("open", () => resume(Effect.succeed({ seat, socket, frames, closes })))
		socket.addEventListener("error", () => resume(Effect.die(new Error(`socket ${seat} refused`))))
	})

/** Posts a claim and returns the raw status and refusal kind, for refused requests. */
const claimStatus = (origin: string, code: CreatedRoom["code"], cookie: string) =>
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient

		const response = yield* client.execute(
			HttpClientRequest.post(`${origin}${claimPath(code)}`).pipe(
				HttpClientRequest.setHeader("Origin", origin),
				HttpClientRequest.setHeader("Cookie", cookie),
				HttpClientRequest.bodyJsonUnsafe({ probe: false }),
			),
		)

		const body = yield* HttpClientResponse.schemaBodyJson(RoomRefusal)(response)

		return {
			status: response.status,
			kind: body.kind,
			setCookie: Cookies.toCookieHeader(response.cookies),
		}
	}).pipe(Effect.provide(FetchHttpClient.layer), Effect.orDie)

/** True when the socket upgrade is refused before it opens. */
const upgradeRefused = (origin: string, code: CreatedRoom["code"], cookie: string) =>
	Effect.callback<boolean>(resume => {
		const url = `${Str.replace(/^http/, "ws")(origin)}${roomPaths.socket(code)}`

		// Node's WebSocket takes request headers in its second argument, which DOM typings omit.
		const socket: WebSocket = Reflect.construct(WebSocket, [
			url,
			{ headers: { Origin: origin, Cookie: cookie } },
		])

		socket.addEventListener("open", () => {
			socket.close(1000, "done")
			resume(Effect.succeed(false))
		})
		socket.addEventListener("error", () => resume(Effect.succeed(true)))
	})

/** Waits until every socket has received a frame beyond `counts`. */
const settled = (seats: readonly Seat[], counts: readonly number[]) =>
	Effect.suspend(() =>
		Array.every(seats, (seat, index) =>
			Option.exists(Array.get(counts, index), count => seat.frames.length > count),
		)
			? Effect.void
			: Effect.fail("pending"),
	).pipe(Effect.retry({ times: 100, schedule: Schedule.spaced("50 millis") }), Effect.orDie)

const latest = (seat: Seat): RoomSnapshot =>
	// Every connected socket receives a snapshot on connect.
	Option.getOrThrow(
		Array.findFirst(Array.reverse(seat.frames), frame => frame.message.kind === "snapshot").pipe(
			Option.flatMap(frame =>
				frame.message.kind === "snapshot" ? Option.some(frame.message) : Option.none(),
			),
		),
	)

let id = 1

const placement = (seat: Seat): Option.Option<Submit["attempt"]> => {
	const { stage } = latest(seat)

	if (stage.kind !== "setup") return Option.none()
	const { progress } = stage.view

	if (progress.kind === "settlement")
		return Option.map(Array.head(progress.legalVertices), vertex => ({
			expected: progress.expected,
			seat: seat.seat,
			placement: { kind: "settlement" as const, vertex },
		}))

	if (progress.kind === "road")
		return Option.map(Array.head(progress.legalEdges), edge => ({
			expected: progress.expected,
			seat: seat.seat,
			placement: { kind: "road" as const, edge },
		}))

	return Option.none()
}

const roll = (seat: Seat): Option.Option<Submit["attempt"]> => {
	const { stage } = latest(seat)

	return stage.kind === "playing" && stage.view.turn.kind === "awaiting-roll"
		? Option.some(stage.view.turn.roll)
		: Option.none()
}

const send = (seats: readonly Seat[], from: Seat, message: ClientMessage) =>
	Effect.gen(function* () {
		const counts = Array.map(seats, seat => seat.frames.length)
		from.socket.send(encodeMessage(message))
		yield* settled(seats, counts)
		yield* Effect.sleep("100 millis")
	})

const seatAt = (seats: readonly Seat[], index: number) =>
	// The suite connects three seats before reading any.
	Option.getOrThrow(Array.get(seats, index))

test(
	"two seats never receive each other's hand",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))
		const created = yield* post(origin, paths.rooms.create(), CreatedRoom, {})
		const { code } = created.body
		const b = yield* post(origin, claimPath(code), ClaimedSeat, { probe: false })
		const c = yield* post(origin, claimPath(code), ClaimedSeat, { probe: false })
		expect([created.body.seat, b.body.seat, c.body.seat]).toEqual(["A", "B", "C"])

		const seats = yield* Effect.forEach(
			[
				["A", created.cookie],
				["B", b.cookie],
				["C", c.cookie],
			] as const,
			([seat, cookie]) => connect(origin, code, seat, cookie),
			{ concurrency: 1 },
		)

		const seatA = seatAt(seats, 0)
		const seatB = seatAt(seats, 1)
		yield* settled(seats, [0, 0, 0])
		yield* send(seats, seatA, { kind: "start", id: id++, settings: standardSettings })

		for (let guard = 0; guard < 40; guard++) {
			const actor = Array.findFirst(seats, seat => Option.isSome(placement(seat)))

			if (Option.isNone(actor)) break
			const attempt = Option.getOrThrow(placement(actor.value))
			yield* send(seats, actor.value, { kind: "submit", id: id++, attempt })
		}

		// The seat that the room drew to go first.
		const roller = Option.getOrThrow(Array.findFirst(seats, seat => Option.isSome(roll(seat))))
		const attempt = Option.getOrThrow(roll(roller))
		yield* send(seats, roller, { kind: "submit", id: id++, attempt })

		expect(latest(seatB).stage.kind).toBe("playing")
		expect(seatA.frames.length).toBeGreaterThan(10)

		for (const frame of seatA.frames) {
			if (frame.message.kind !== "snapshot") continue
			const { stage } = frame.message
			expect(stage.viewer).toBe("A")

			if (stage.kind !== "lobby") expect(stage.view.own.id).toBe("A")
			expect(occurrences(frame.text, '"hand"')).toBeLessThanOrEqual(1)
			expect(frame.text).not.toContain('"remaining":[')
		}

		for (const frame of seatB.frames)
			if (frame.message.kind === "snapshot") expect(frame.message.stage.viewer).toBe("B")

		for (const seat of seats) seat.socket.close(1000, "done")

		// Reconnect after every socket closed: the room serves B's current snapshot from its record.
		const before = latest(seatB)
		yield* Effect.sleep("500 millis")
		const again = yield* connect(origin, code, "B", b.cookie)
		yield* settled([again], [0])
		const first = latest(again)
		expect(first.version).toBe(before.version)
		expect(first.stage.viewer).toBe("B")

		if (first.stage.kind === "playing" && before.stage.kind === "playing")
			expect(first.stage.view.revision).toBe(before.stage.view.revision)
		else expect.unreachable("Expected a playing snapshot after reconnect")
		again.socket.close(1000, "done")
	}),
	180_000,
)

test(
	"a request carrying cookies for two different seats is refused on claim and upgrade",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))
		const created = yield* post(origin, paths.rooms.create(), CreatedRoom, {})
		const { code } = created.body
		const b = yield* post(origin, claimPath(code), ClaimedSeat, { probe: false })
		const both = `${created.cookie}; ${b.cookie}`

		const claim = yield* claimStatus(origin, code, both)
		expect(claim).toEqual({ status: 409, kind: "ambiguous-seat", setCookie: "" })

		const bothRefused = yield* upgradeRefused(origin, code, both)
		expect(bothRefused).toBe(true)

		// Each cookie alone still opens its own seat.
		const aloneRefused = yield* Effect.forEach(
			[created.cookie, b.cookie],
			cookie => upgradeRefused(origin, code, cookie),
			{ concurrency: 1 },
		)

		expect(aloneRefused).toEqual([false, false])
	}),
	60_000,
)

test(
	"a browser that already holds a seat keeps it when it claims again",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))
		const created = yield* post(origin, paths.rooms.create(), CreatedRoom, {})
		const { code } = created.body

		// The host opens the invite link in the same browser and joins.
		const again = yield* post(
			origin,
			claimPath(code),
			ClaimedSeat,
			{ probe: false },
			created.cookie,
		)

		expect(again.body.seat).toBe("A")
		expect(again.cookie).toBe("")

		// A stale seat cookie sent before the valid one does not hide the held seat.
		const stale = `settle-seat=${Str.repeat(64)("0")}`

		const shadowed = yield* post(
			origin,
			claimPath(code),
			ClaimedSeat,
			{ probe: false },
			`${stale}; ${created.cookie}`,
		)

		expect(shadowed.body.seat).toBe("A")
		expect(shadowed.cookie).toBe("")
		const both = yield* connect(origin, code, "A", `${stale}; ${created.cookie}`)
		yield* settled([both], [0])
		expect(latest(both).stage.viewer).toBe("A")
		both.socket.close(1000, "done")

		// The host's cookie still opens seat A, and seat B is still free for someone else.
		const host = yield* connect(origin, code, "A", created.cookie)
		yield* settled([host], [0])
		const lobby = latest(host).stage
		expect(lobby.viewer).toBe("A")

		if (lobby.kind === "lobby")
			expect(Array.map(lobby.seats, seat => seat.claimed)).toEqual([true, false, false, false])
		else expect.unreachable("Expected the lobby")
		const b = yield* post(origin, claimPath(code), ClaimedSeat, { probe: false })
		expect(b.body.seat).toBe("B")
		expect(b.cookie).not.toBe("")
		host.socket.close(1000, "done")
	}),
	60_000,
)

test(
	"a second seat's cookie planted only on the socket path lets claims succeed while every upgrade is refused",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))
		const created = yield* post(origin, paths.rooms.create(), CreatedRoom, {})
		const { code } = created.body
		const b = yield* post(origin, claimPath(code), ClaimedSeat, { probe: false })

		// A cookie scoped to the socket path rides only on the upgrade, never on a claim.
		const onSocket = `${created.cookie}; ${b.cookie}`

		for (let attempt = 0; attempt < 3; attempt++) {
			const claim = yield* post(
				origin,
				claimPath(code),
				ClaimedSeat,
				{ probe: false },
				created.cookie,
			)

			expect([claim.body.seat, claim.cookie]).toEqual(["A", ""])
			const refused = yield* upgradeRefused(origin, code, onSocket)
			expect(refused).toBe(true)
		}

		const alone = yield* upgradeRefused(origin, code, created.cookie)
		expect(alone).toBe(false)
	}),
	60_000,
)

/** The reply to message `id` on this socket, once it has arrived. */
const replyTo = (seat: Seat, id: number) =>
	Array.findFirst(seat.frames, ({ message }) =>
		message.kind === "accepted"
			? message.id === id
			: message.kind === "rejected" && Option.contains(message.id, id),
	).pipe(Option.map(({ message }) => message))

const until = <A>(probe: () => Option.Option<A>) =>
	Effect.suspend(() => Effect.fromOption(probe())).pipe(
		Effect.retry({ times: 200, schedule: Schedule.spaced("50 millis") }),
		Effect.orDie,
	)

/** Sends `message` from `from` and waits for the room's reply to it. */
const ask = (from: Seat, message: ClientMessage) =>
	Effect.gen(function* () {
		from.socket.send(encodeMessage(message))

		return yield* until(() => replyTo(from, message.id))
	})

const closeOf = (seat: Seat) => until(() => Array.head(seat.closes))

const claimedSeats = (snapshot: RoomSnapshot) =>
	snapshot.stage.kind === "lobby"
		? Array.map(
				Array.filter(snapshot.stage.seats, seat => seat.claimed),
				seat => seat.id,
			)
		: []

/** A lobby with seats A to the last of `guests` claimed, and a socket open for each. */
const lobbyWith = (origin: string, guests: ReadonlyArray<SeatId>) =>
	Effect.gen(function* () {
		const created = yield* post(origin, paths.rooms.create(), CreatedRoom, {})
		const { code } = created.body
		const cookies: Array<readonly [SeatId, string]> = [["A", created.cookie]]

		for (const guest of guests) {
			const claimed = yield* post(origin, claimPath(code), ClaimedSeat, { probe: false })
			expect(claimed.body.seat).toBe(guest)
			cookies.push([guest, claimed.cookie])
		}

		const seats = yield* Effect.forEach(
			cookies,
			([seat, cookie]) => connect(origin, code, seat, cookie),
			{ concurrency: 1 },
		)

		yield* settled(
			seats,
			Array.map(seats, () => 0),
		)

		const cookieOf = (seat: SeatId) =>
			Option.getOrThrow(Array.findFirst(cookies, ([held]) => held === seat))[1]

		return { code, seats, cookieOf, host: seatAt(seats, 0) }
	})

const closeAll = (seats: ReadonlyArray<Seat>) =>
	Effect.sync(() => {
		for (const seat of seats) seat.socket.close(1000, "done")
	})

test(
	"the host removes a seat: its sockets close with 4001 and get nothing more, the others see the new lobby, and its cookie is refused",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))
		const room = yield* lobbyWith(origin, ["B", "C"])
		const [firstB, seatC] = [seatAt(room.seats, 1), seatAt(room.seats, 2)]
		// Seat B has a second tab open on the same cookie.
		const secondB = yield* connect(origin, room.code, "B", room.cookieOf("B"))
		yield* settled([secondB], [0])
		const bFrames = [firstB.frames.length, secondB.frames.length]
		const cFrames = seatC.frames.length
		const removal = id++

		const answer = yield* ask(room.host, { kind: "remove", id: removal, seat: "B" })
		expect(answer).toEqual({ kind: "accepted", id: removal })

		for (const seatB of [firstB, secondB]) {
			const closed = yield* closeOf(seatB)
			expect(closed).toEqual({
				code: removedClose.code,
				reason: removedClose.reason,
			})
		}

		// Nothing reached a removed socket after the removal.
		expect([firstB.frames.length, secondB.frames.length]).toEqual(bFrames)

		// The host's own snapshot comes before its Accepted, and shows seat B open; so does C's.
		const hostFrames = Array.map(room.host.frames, ({ message }) => message)
		const accepted = Array.findFirstIndex(hostFrames, message => message.kind === "accepted")
		const lastView = Array.findLastIndex(hostFrames, message => message.kind === "snapshot")
		expect(Option.getOrThrow(lastView)).toBeLessThan(Option.getOrThrow(accepted))
		expect(claimedSeats(latest(room.host))).toEqual(["A", "C"])
		yield* settled([seatC], [cFrames])
		expect(claimedSeats(latest(seatC))).toEqual(["A", "C"])
		expect(latest(seatC).version).toBe(latest(room.host).version)

		// The removed cookie opens nothing, and a claim carrying it is a fresh claim for seat B.
		const removedRefused = yield* upgradeRefused(origin, room.code, room.cookieOf("B"))
		expect(removedRefused).toBe(true)

		const again = yield* post(
			origin,
			claimPath(room.code),
			ClaimedSeat,
			{ probe: false },
			room.cookieOf("B"),
		)

		expect(again.body.seat).toBe("B")
		expect(again.cookie).not.toBe("")

		const stillRefused = yield* upgradeRefused(origin, room.code, room.cookieOf("B"))
		expect(stillRefused).toBe(true)
		const rejoined = yield* connect(origin, room.code, "B", again.cookie)
		yield* settled([rejoined], [0])
		expect(latest(rejoined).stage.viewer).toBe("B")
		yield* closeAll([...room.seats, rejoined])
	}),
	60_000,
)

test(
	"the host frees a seat whose claim reply was lost, and the next claim takes it",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))
		const room = yield* lobbyWith(origin, [])

		const hostFrames = room.host.frames.length
		// The room records this claim, but the browser never stores the cookie.
		const lost = yield* post(origin, claimPath(room.code), ClaimedSeat, { probe: false })
		expect(lost.body.seat).toBe("B")
		yield* settled([room.host], [hostFrames])
		expect(claimedSeats(latest(room.host))).toEqual(["A", "B"])

		const removal = id++
		const answer = yield* ask(room.host, { kind: "remove", id: removal, seat: "B" })
		expect(answer).toEqual({ kind: "accepted", id: removal })
		expect(claimedSeats(latest(room.host))).toEqual(["A"])

		const next = yield* post(origin, claimPath(room.code), ClaimedSeat, { probe: false })
		expect(next.body.seat).toBe("B")
		const lostRefused = yield* upgradeRefused(origin, room.code, lost.cookie)
		expect(lostRefused).toBe(true)
		yield* closeAll(room.seats)
	}),
	60_000,
)

test(
	"only the host removes, only a taken seat other than its own, and nothing changes otherwise",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))
		const room = yield* lobbyWith(origin, ["B", "C"])
		const [seatB, seatC] = [seatAt(room.seats, 1), seatAt(room.seats, 2)]
		const before = latest(room.host).version
		const counts = Array.map(room.seats, seat => seat.frames.length)

		const refusals = [
			[seatB, "C", "not-host"],
			[seatC, "A", "not-host"],
			[room.host, "A", "not-removable"],
			[room.host, "D", "not-removable"],
		] as const

		for (const [from, target, kind] of refusals) {
			const message = id++
			const answer = yield* ask(from, { kind: "remove", id: message, seat: target })
			expect({ from: from.seat, target, answer }).toEqual({
				from: from.seat,
				target,
				answer: { kind: "rejected", id: Option.some(message), reason: { kind } },
			})
		}

		yield* Effect.sleep("300 millis")

		// No view was sent to anyone, and every seat still holds.
		expect(
			Array.map(
				room.seats,
				(seat, index) =>
					Array.filter(
						seat.frames.slice(Option.getOrElse(Array.get(counts, index), () => 0)),
						({ message }) => message.kind === "snapshot",
					).length,
			),
		).toEqual([0, 0, 0])
		expect(latest(room.host).version).toBe(before)

		for (const seat of ["B", "C"] as const) {
			const refused = yield* upgradeRefused(origin, room.code, room.cookieOf(seat))
			expect(refused).toBe(false)
		}

		yield* closeAll(room.seats)
	}),
	60_000,
)

test(
	"removal and start race only one way at a time, and a removed cookie stays out after the start",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))

		// Removal first: the roster has a gap, so the start that follows is refused.
		const gap = yield* lobbyWith(origin, ["B", "C"])
		const [removeC, startAfter] = [id++, id++]
		gap.host.socket.send(encodeMessage({ kind: "remove", id: removeC, seat: "C" }))
		gap.host.socket.send(
			encodeMessage({ kind: "start", id: startAfter, settings: standardSettings }),
		)
		const reply1 = yield* until(() => replyTo(gap.host, removeC))
		expect(reply1).toEqual({
			kind: "accepted",
			id: removeC,
		})
		const reply2 = yield* until(() => replyTo(gap.host, startAfter))
		expect(reply2).toEqual({
			kind: "rejected",
			id: Option.some(startAfter),
			reason: { kind: "roster" },
		})
		expect(latest(gap.host).stage.kind).toBe("lobby")
		yield* closeAll(gap.seats)

		// Start first: the removal that follows is refused, and every seat stays in the game.
		const full = yield* lobbyWith(origin, ["B", "C"])
		const [startFirst, removeAfter] = [id++, id++]
		full.host.socket.send(
			encodeMessage({ kind: "start", id: startFirst, settings: standardSettings }),
		)
		full.host.socket.send(encodeMessage({ kind: "remove", id: removeAfter, seat: "C" }))
		const reply3 = yield* until(() => replyTo(full.host, startFirst))
		expect(reply3).toEqual({
			kind: "accepted",
			id: startFirst,
		})
		const reply4 = yield* until(() => replyTo(full.host, removeAfter))
		expect(reply4).toEqual({
			kind: "rejected",
			id: Option.some(removeAfter),
			reason: { kind: "wrong-phase" },
		})
		const startedC = Option.getOrThrow(Array.get(full.seats, 2))
		yield* until(() =>
			latest(startedC).stage.kind === "setup" ? Option.some(true) : Option.none(),
		)
		const cStillIn = yield* upgradeRefused(origin, full.code, full.cookieOf("C"))
		expect(cStillIn).toBe(false)
		yield* closeAll(full.seats)

		// Removing the last of four keeps A to C, so the game starts with three and D stays out.
		const four = yield* lobbyWith(origin, ["B", "C", "D"])
		const [removeD, startThree] = [id++, id++]
		four.host.socket.send(encodeMessage({ kind: "remove", id: removeD, seat: "D" }))
		four.host.socket.send(
			encodeMessage({ kind: "start", id: startThree, settings: standardSettings }),
		)
		const reply5 = yield* until(() => replyTo(four.host, removeD))
		expect(reply5).toEqual({
			kind: "accepted",
			id: removeD,
		})
		const reply6 = yield* until(() => replyTo(four.host, startThree))
		expect(reply6).toEqual({
			kind: "accepted",
			id: startThree,
		})
		const setup = latest(four.host).stage
		expect(setup.kind === "setup" ? setup.view.seats.length : 0).toBe(3)
		const dRefused = yield* upgradeRefused(origin, four.code, four.cookieOf("D"))
		expect(dRefused).toBe(true)
		const dClaim = yield* claimStatus(origin, four.code, four.cookieOf("D"))
		expect(dClaim).toEqual({ status: 409, kind: "started", setCookie: "" })
		yield* closeAll(four.seats)
	}),
	90_000,
)

test(
	"a browser with no account, or a forged session, is a guest's",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))

		for (const cookie of ["", "__Secure-better-auth.session_token=forged.signature"]) {
			const client = yield* HttpApiClient.make(AccountsApi, {
				baseUrl: origin,
				transformClient: HttpClient.mapRequest(HttpClientRequest.setHeader("Cookie", cookie)),
			})

			const guest = yield* client.accounts.current()
			expect(guest.account).toEqual(Option.none())
		}
	}).pipe(Effect.provide(FetchHttpClient.layer), Effect.orDie),
	60_000,
)

test(
	"a removal racing a stranger's claim never leaves a seat with two holders or a lost seat",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))

		for (let round = 0; round < 4; round++) {
			const room = yield* lobbyWith(origin, ["B"])
			const removal = id++

			const [answer, stranger] = yield* Effect.all(
				[
					ask(room.host, { kind: "remove", id: removal, seat: "B" }),
					post(origin, claimPath(room.code), ClaimedSeat, { probe: false }),
				],
				{ concurrency: "unbounded" },
			)

			expect(answer).toEqual({ kind: "accepted", id: removal })
			// Claim first: the stranger took C, then B was removed. Removal first: the stranger took B.
			expect(["B", "C"]).toContain(stranger.body.seat)

			const strangerSeat = yield* connect(origin, room.code, stranger.body.seat, stranger.cookie)
			yield* settled([strangerSeat], [0])
			expect(latest(strangerSeat).stage.viewer).toBe(stranger.body.seat)
			expect(claimedSeats(latest(strangerSeat))).toEqual(["A", stranger.body.seat])

			const removedRefused = yield* upgradeRefused(origin, room.code, room.cookieOf("B"))
			expect(removedRefused).toBe(true)
			yield* closeAll([...room.seats, strangerSeat])
		}
	}),
	90_000,
)

/**
 * A socket that never answers the room's close frame, so the room's side stays
 * open the way a misbehaving or malicious client can keep it. Node's WebSocket
 * answers closes itself, so this speaks the upgrade and frames over a raw TCP
 * connection from `NodeSocket.makeNet`. It lives in the caller's scope; closing
 * the scope drops the TCP connection.
 */
interface Stubborn {
	readonly frames: Array<ServerMessage>
	readonly closes: Array<{ readonly code: number; readonly reason: string }>
	readonly send: (message: ClientMessage) => Effect.Effect<void>
}

const concat = (left: Uint8Array, right: Uint8Array) => {
	const joined = new Uint8Array(left.length + right.length)
	joined.set(left)
	joined.set(right, left.length)

	return joined
}

const utf8 = new TextEncoder()

const fromUtf8 = new TextDecoder()

/** One masked client text frame. */
const textFrame = (text: string) => {
	const payload = utf8.encode(text)
	const mask = Uint8Array.of(0x13, 0x57, 0x9b, 0xdf)

	const length =
		payload.length < 126
			? Uint8Array.of(0x80 | payload.length)
			: Uint8Array.of(0x80 | 126, payload.length >> 8, payload.length & 0xff)

	const masked = payload.map((byte, index) => byte ^ (mask[index % 4] ?? 0))

	return concat(concat(concat(Uint8Array.of(0x81), length), mask), masked)
}

const stubborn = (origin: string, code: CreatedRoom["code"], cookie: string) =>
	Effect.gen(function* () {
		const { hostname, port } = yield* Effect.fromResult(Url.fromString(origin))
		const socket = yield* NodeSocket.makeNet({ host: hostname, port: Number(port) })
		const reader = yield* socket.reader
		const writer = yield* socket.writer
		const frames: Stubborn["frames"] = []
		const closes: Stubborn["closes"] = []
		let pending = new Uint8Array(0)
		let upgraded = false

		/** Parses whole frames off `pending`; a close is recorded and never answered. */
		const drain = () => {
			for (;;) {
				if (pending.length < 2) return
				const [first, second] = [pending[0] ?? 0, pending[1] ?? 0]
				const short = second & 0x7f
				const header = short === 126 ? 4 : short === 127 ? 10 : 2

				if (pending.length < header) return

				const length =
					short === 126
						? ((pending[2] ?? 0) << 8) | (pending[3] ?? 0)
						: short === 127
							? Number(new DataView(pending.buffer, pending.byteOffset + 2, 8).getBigUint64(0))
							: short

				if (pending.length < header + length) return
				const payload = pending.slice(header, header + length)
				pending = pending.slice(header + length)
				const opcode = first & 0x0f

				if (opcode === 1) frames.push(decodeFrame(fromUtf8.decode(payload)))

				if (opcode === 8)
					closes.push({
						code: ((payload[0] ?? 0) << 8) | (payload[1] ?? 0),
						reason: fromUtf8.decode(payload.slice(2)),
					})
			}
		}

		const feed = (chunk: Uint8Array | string) => {
			pending = concat(pending, Predicate.isString(chunk) ? utf8.encode(chunk) : chunk)

			if (!upgraded) {
				const text = fromUtf8.decode(pending)
				const end = Str.indexOf("\r\n\r\n")(text)

				if (Option.isNone(end)) return

				// A refused upgrade fails the test that opened this socket.
				if (!Str.startsWith("HTTP/1.1 101")(text))
					throw new Error(`upgrade refused: ${Str.slice(0, 40)(text)}`)
				upgraded = true
				pending = pending.slice(utf8.encode(Str.slice(0, end.value + 4)(text)).length)
			}

			drain()
		}

		yield* Effect.forkScoped(
			reader.pull.pipe(
				Effect.flatMap(chunks => Effect.sync(() => Array.forEach(chunks, feed))),
				Effect.forever,
				Effect.ignore,
			),
		)

		yield* writer.write(
			Array.join(
				[
					`GET ${roomPaths.socket(code)} HTTP/1.1`,
					`Host: ${hostname}:${port}`,
					`Origin: ${origin}`,
					`Cookie: ${cookie}`,
					"Upgrade: websocket",
					"Connection: Upgrade",
					"Sec-WebSocket-Version: 13",
					"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
					"",
					"",
				],
				"\r\n",
			),
		)

		// Every accepted socket receives its view at once.
		yield* until(() => Array.head(frames))

		const send = (message: ClientMessage) =>
			writer.write(textFrame(encodeMessage(message))).pipe(Effect.orDie)

		return { frames, closes, send } satisfies Stubborn
	}).pipe(Effect.orDie)

/** Seat A, a removed seat B whose old socket ignores the close, C, and a stranger who took B. */
const removedButOpen = (origin: string) =>
	Effect.gen(function* () {
		const room = yield* lobbyWith(origin, ["B", "C"])
		const old = yield* stubborn(origin, room.code, room.cookieOf("B"))
		const removal = id++
		const answer = yield* ask(room.host, { kind: "remove", id: removal, seat: "B" })
		expect(answer).toEqual({ kind: "accepted", id: removal })
		const afterRemoval = old.frames.length
		const hostBefore = room.host.frames.length
		const stranger = yield* post(origin, claimPath(room.code), ClaimedSeat, { probe: false })
		expect(stranger.body.seat).toBe("B")
		const strangerSeat = yield* connect(origin, room.code, "B", stranger.cookie)
		yield* settled([strangerSeat, room.host], [0, hostBefore])

		return { room, old, afterRemoval, strangerSeat }
	})

test(
	"a removed socket that ignores the close never acts again, even after its seat is taken and the game starts",
	Effect.scoped(
		Effect.gen(function* () {
			const { url } = yield* stack
			const origin = Option.getOrThrow(Option.fromNullishOr(url))
			const { room, old, strangerSeat } = yield* removedButOpen(origin)
			const seatC = seatAt(room.seats, 2)
			const live = [room.host, strangerSeat, seatC]

			yield* send(live, room.host, { kind: "start", id: id++, settings: standardSettings })

			// The room draws who goes first. The others place until seat B, now the stranger, is to place.
			while (Option.isNone(placement(strangerSeat))) {
				const seat = Option.getOrThrow(
					Array.findFirst(live, each => Option.isSome(placement(each))),
				)

				const attempt = Option.getOrThrow(placement(seat))
				yield* send(live, seat, { kind: "submit", id: id++, attempt })
			}

			const attempt = Option.getOrThrow(placement(strangerSeat))
			expect(attempt).toMatchObject({ seat: "B" })
			const version = latest(room.host).version
			const counts = Array.map(live, seat => seat.frames.length)

			// The old socket still holds seat B's attachment. Nothing it sends may act.
			yield* old.send({ kind: "start", id: id++, settings: standardSettings })
			yield* old.send({ kind: "remove", id: id++, seat: "C" })
			yield* old.send({ kind: "submit", id: id++, attempt })
			yield* Effect.sleep("1 second")

			expect(Array.map(live, seat => seat.frames.length)).toEqual(counts)
			expect(Array.filter(old.frames, frame => frame.kind !== "snapshot")).toEqual([])

			// The placement is still open: the stranger's own submit of it applies, one version on.
			const own = id++
			strangerSeat.socket.send(encodeMessage({ kind: "submit", id: own, attempt }))
			const reply = yield* until(() => replyTo(strangerSeat, own))
			expect(reply).toEqual({ kind: "accepted", id: own })
			yield* settled([room.host], [Option.getOrElse(Array.head(counts), () => 0)])
			expect(latest(room.host).version).toBe(version + 1)
			yield* closeAll([...room.seats, strangerSeat])
		}),
	),
	90_000,
)

test(
	"a removed socket that ignores the close receives no frame after the removal, through later views",
	Effect.scoped(
		Effect.gen(function* () {
			const { url } = yield* stack
			const origin = Option.getOrThrow(Option.fromNullishOr(url))
			const { room, old, afterRemoval, strangerSeat } = yield* removedButOpen(origin)

			// Two more views for everyone still seated: D joins, then the host removes D.
			const hostCount = room.host.frames.length
			const d = yield* post(origin, claimPath(room.code), ClaimedSeat, { probe: false })
			expect(d.body.seat).toBe("D")
			yield* settled([room.host], [hostCount])
			const removal = id++
			const answer = yield* ask(room.host, { kind: "remove", id: removal, seat: "D" })
			expect(answer).toEqual({ kind: "accepted", id: removal })
			yield* Effect.sleep("500 millis")

			expect(old.frames.length).toBe(afterRemoval)
			expect(Array.map(old.closes, close => close.code)).toContain(removedClose.code)
			yield* closeAll([...room.seats, strangerSeat])
		}),
	),
	90_000,
)

interface Exchange {
	readonly method: "GET" | "HEAD" | "POST" | "PUT" | "DELETE"
	readonly path: string
	readonly origin: Option.Option<string>
	readonly cookie: Option.Option<string>
	readonly body: Option.Option<{ readonly text: string; readonly contentType: string }>
}

/** A request from the page's own origin with no cookie and no body. */
const request = (method: Exchange["method"], path: string): Exchange => ({
	method,
	path,
	origin: Option.none(),
	cookie: Option.none(),
	body: Option.none(),
})

const fromOrigin =
	(origin: string) =>
	(exchange: Exchange): Exchange => ({ ...exchange, origin: Option.some(origin) })

const withCookie =
	(cookie: string) =>
	(exchange: Exchange): Exchange => ({ ...exchange, cookie: Option.some(cookie) })

const withBody =
	(text: string, contentType = "application/json") =>
	(exchange: Exchange): Exchange => ({ ...exchange, body: Option.some({ text, contentType }) })

const unchanged = identity<HttpClientRequest.HttpClientRequest>

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

/**
 * Sends one request and returns its status, JSON body, and whether it set a
 * cookie. `Origin` is the page's own unless the request names one; an empty
 * one is left out.
 */
const exchange = (site: string, sent: Exchange) =>
	Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient
		const origin = Option.getOrElse(sent.origin, () => site)

		const response = yield* client.execute(
			HttpClientRequest.make(sent.method)(`${site}${sent.path}`).pipe(
				Str.isNonEmpty(origin) ? HttpClientRequest.setHeader("Origin", origin) : unchanged,
				Option.match(sent.cookie, {
					onNone: () => unchanged,
					onSome: cookie => HttpClientRequest.setHeader("Cookie", cookie),
				}),
				Option.match(sent.body, {
					onNone: () => unchanged,
					onSome: ({ text, contentType }) => HttpClientRequest.bodyText(text, contentType),
				}),
			),
		)

		const text = yield* response.text

		return {
			status: response.status,
			body: decodeJson(text),
			setsCookie: !Cookies.isEmpty(response.cookies),
		}
	}).pipe(Effect.provide(FetchHttpClient.layer), Effect.orDie)

interface Answer {
	readonly status: number
	readonly body: Option.Option<unknown>
	readonly setsCookie: boolean
}

const refused = (status: number, kind: RoomRefusal["kind"]): Answer => ({
	status,
	body: Option.some({ kind }),
	setsCookie: false,
})

const seated = (code: CreatedRoom["code"], seat: SeatId, setsCookie: boolean): Answer => ({
	status: 200,
	body: Option.some({ code, seat }),
	setsCookie,
})

const noBody = (status: number): Answer => ({ status, body: Option.none(), setsCookie: false })

test(
	"every room route answers with its exact status and body",
	Effect.gen(function* () {
		const { url } = yield* stack
		const site = Option.getOrThrow(Option.fromNullishOr(url))
		const host = yield* post(site, paths.rooms.create(), CreatedRoom, {})
		const { code } = host.body
		const create = paths.rooms.create()
		const seats = claimPath(code)
		const socket = roomPaths.socket(code)
		// The URL builder refuses a malformed code, so these paths are built by hand.
		const seatsAt = (segment: string) => `/api/rooms/${segment}/seats`
		const malformed = seatsAt("NOTACODE")
		const foreign = fromOrigin("http://elsewhere.example")
		const claiming = withBody('{"probe":false}')
		const stale = `settle-seat=${Str.repeat(64)("0")}`
		const encoded = `%${Option.getOrThrow(Str.charCodeAt(code, 0)).toString(16)}${Str.slice(1)(code)}`

		const created = yield* exchange(site, request("POST", create))
		expect([created.status, created.setsCookie]).toEqual([200, true])
		// A query string is not part of the path.
		const queried = yield* exchange(site, request("POST", `${create}?x=1`))
		expect([queried.status, queried.setsCookie]).toEqual([200, true])

		const table: ReadonlyArray<readonly [string, Exchange, Answer]> = [
			[
				"create from a foreign origin",
				foreign(request("POST", create)),
				refused(403, "forbidden-origin"),
			],
			[
				"create without an origin",
				fromOrigin("")(request("POST", create)),
				refused(403, "forbidden-origin"),
			],
			[
				"create from origin null",
				fromOrigin("null")(request("POST", create)),
				refused(403, "forbidden-origin"),
			],
			["GET on create", request("GET", create), refused(404, "not-found")],
			["PUT on create", request("PUT", create), refused(404, "not-found")],
			["HEAD on create", request("HEAD", create), noBody(404)],
			["create with a trailing slash", request("POST", `${create}/`), refused(404, "not-found")],
			["a fresh claim", claiming(request("POST", seats)), seated(code, "B", true)],
			// The literal path routes: a percent escape or `;` anywhere in it is not found,
			// even where decoding or cutting at `;` would name a route. These run while seats are free.
			["create with a `;` suffix", request("POST", `${create};x`), refused(404, "not-found")],
			["create with an escaped letter", request("POST", "/api/r%6foms"), refused(404, "not-found")],
			[
				"a percent-encoded code",
				claiming(request("POST", seatsAt(encoded))),
				refused(404, "not-found"),
			],
			[
				"an escaped letter in seats",
				claiming(request("POST", `${roomPaths.scope(code)}/se%61ts`)),
				refused(404, "not-found"),
			],
			[
				"claim with a `;` suffix",
				claiming(request("POST", `${seats};x`)),
				refused(404, "not-found"),
			],
			[
				"socket with a `;` suffix",
				withCookie(host.cookie)(request("GET", `${socket};x`)),
				refused(404, "not-found"),
			],
			[
				"a socket with a percent-encoded code",
				withCookie(host.cookie)(request("GET", roomPaths.socket(encoded))),
				refused(404, "not-found"),
			],
			[
				"the host claims again",
				claiming(withCookie(host.cookie)(request("POST", seats))),
				seated(code, "A", false),
			],
			[
				"a stale cookie before the host's",
				claiming(withCookie(`${stale}; ${host.cookie}`)(request("POST", seats))),
				seated(code, "A", false),
			],
			[
				"claim from a foreign origin",
				claiming(foreign(request("POST", seats))),
				refused(403, "forbidden-origin"),
			],
			[
				"claim without an origin",
				claiming(fromOrigin("")(request("POST", seats))),
				refused(403, "forbidden-origin"),
			],
			[
				"a body that is not JSON",
				withBody("nope")(request("POST", seats)),
				refused(400, "malformed"),
			],
			["an empty body", withBody("")(request("POST", seats)), refused(400, "malformed")],
			[
				"a body that does not say whether it is a probe",
				withBody("{}")(request("POST", seats)),
				refused(400, "malformed"),
			],
			[
				"a probe that is neither true nor false",
				withBody('{"probe":"no"}')(request("POST", seats)),
				refused(400, "malformed"),
			],
			[
				"a bad body from a foreign origin",
				withBody("nope")(foreign(request("POST", seats))),
				refused(403, "forbidden-origin"),
			],
			[
				"a JSON body sent as text/plain",
				withBody('{"probe":false}', "text/plain")(request("POST", seats)),
				seated(code, "C", true),
			],
			[
				"a body with an extra field",
				withBody('{"probe":false,"extra":1}')(request("POST", seats)),
				seated(code, "D", true),
			],
			["claim in a full room", claiming(request("POST", seats)), refused(409, "seat-taken")],
			[
				"claim in an unknown room",
				claiming(request("POST", claimPath(Str.repeat(26)("a")))),
				refused(404, "no-room"),
			],
			["a malformed code", claiming(request("POST", malformed)), refused(404, "not-found")],
			[
				"an upper-case code",
				claiming(request("POST", seatsAt(Str.toUpperCase(code)))),
				refused(404, "not-found"),
			],
			[
				"a malformed code from a foreign origin",
				claiming(foreign(request("POST", malformed))),
				refused(404, "not-found"),
			],
			["GET on claim", request("GET", seats), refused(404, "not-found")],
			["DELETE on claim", request("DELETE", seats), refused(404, "not-found")],
			[
				"claim with a trailing slash",
				claiming(request("POST", `${seats}/`)),
				refused(404, "not-found"),
			],
			[
				"claim with an extra segment",
				claiming(request("POST", `${seats}/x`)),
				refused(404, "not-found"),
			],
			[
				"a socket request without an upgrade",
				withCookie(host.cookie)(request("GET", socket)),
				refused(426, "malformed"),
			],
			[
				"a socket request from a foreign origin",
				withCookie(host.cookie)(foreign(request("GET", socket))),
				refused(403, "forbidden-origin"),
			],
			[
				"a socket with a malformed code",
				request("GET", "/api/rooms/NOTACODE/socket"),
				refused(404, "not-found"),
			],
			["POST on socket", request("POST", socket), refused(404, "not-found")],
			["HEAD on socket", withCookie(host.cookie)(request("HEAD", socket)), noBody(404)],
			["socket with a trailing slash", request("GET", `${socket}/`), refused(404, "not-found")],
			["an unknown API path", request("GET", "/api/other"), refused(404, "not-found")],
			["the room scope itself", request("POST", roomPaths.scope(code)), refused(404, "not-found")],
		]

		for (const [label, sent, expected] of table)
			expect({ label, ...(yield* exchange(site, sent)) }).toEqual({ label, ...expected })

		// A started room closes its free seats but still returns a held one.
		const started = yield* post(site, create, CreatedRoom, {})
		const startedSeats = claimPath(started.body.code)
		yield* post(site, startedSeats, ClaimedSeat, { probe: false })
		yield* post(site, startedSeats, ClaimedSeat, { probe: false })
		const starter = yield* connect(site, started.body.code, "A", started.cookie)
		yield* settled([starter], [0])
		yield* send([starter], starter, { kind: "start", id: id++, settings: standardSettings })
		starter.socket.close(1000, "done")
		const late = yield* exchange(site, claiming(request("POST", startedSeats)))
		expect(late).toEqual(refused(409, "started"))

		const held = yield* exchange(
			site,
			claiming(withCookie(started.cookie)(request("POST", startedSeats))),
		)

		expect(held).toEqual(seated(started.body.code, "A", false))
	}),
	120_000,
)
