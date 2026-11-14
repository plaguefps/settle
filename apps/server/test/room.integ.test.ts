import { DatabaseSync } from "node:sqlite"
// oxlint-disable effecttsgo/unstable-api-usage -- the suite talks to the stack through effect/http and builds room paths from effect/http-api.
import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Test from "@alchemy.run/test/Vitest"
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem"
import { type SeatId } from "@settle/game-engine"
import {
	type ClaimSeat,
	ClaimedSeat,
	ClientFrame,
	type ClientMessage,
	CreatedRoom,
	RoomRefusal,
	roomPaths,
	RoomsApi,
	ServerFrame,
	type ServerMessage,
	type Submit,
	type View,
} from "@settle/protocol"
import * as Alchemy from "alchemy"
import { Array, Duration, Effect, identity, Option, Schedule, Schema, String as Str } from "effect"
import * as FileSystem from "effect/FileSystem"
import { HttpApiClient } from "effect/http-api"
import * as Cookies from "effect/http/Cookies"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import { expect } from "vite-plus/test"
import Stack from "../../../infra/alchemy.run"
import {
	readStored,
	reclaimAfter,
	type SeatCredential,
} from "../src/durable-objects/game-room/room-state"
import { cryptoLayer, hashSecret } from "../src/secrets"

const providers = Cloudflare.providers()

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

		socket.addEventListener("message", event => {
			const text = String(event.data)
			frames.push({ text, message: decodeFrame(text) })
		})

		socket.addEventListener("open", () => resume(Effect.succeed({ seat, socket, frames })))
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
				HttpClientRequest.bodyJsonUnsafe({ seat: "C" }),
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

const latest = (seat: Seat): View =>
	// Every connected socket receives a view on connect.
	Option.getOrThrow(
		Array.findFirst(Array.reverse(seat.frames), frame => frame.message.kind === "view").pipe(
			Option.flatMap(frame =>
				frame.message.kind === "view" ? Option.some(frame.message) : Option.none(),
			),
		),
	)

let id = 1

const placement = (seat: Seat): Option.Option<Submit["attempt"]> => {
	const { view } = latest(seat)

	if (view.kind !== "placing") return Option.none()
	const { progress } = view.view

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
	const { view } = latest(seat)

	return view.kind === "playing" && view.view.turn.kind === "awaiting-roll"
		? Option.some(view.view.turn.roll)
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
		const b = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" })
		const c = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "C" })
		expect([created.body.seat, b.body.seat, c.body.seat]).toEqual(["A", "B", "C"])

		const seats = yield* Effect.forEach(
			[
				["A", created.cookie],
				["B", b.cookie],
				["C", c.cookie],
			] as const,
			([seat, cookie]) => connect(origin, code, seat, cookie),
		)

		const seatA = seatAt(seats, 0)
		const seatB = seatAt(seats, 1)
		yield* settled(seats, [0, 0, 0])
		yield* send(seats, seatA, { kind: "start", id: id++ })

		for (let guard = 0; guard < 40; guard++) {
			const actor = Array.findFirst(seats, seat => Option.isSome(placement(seat)))

			if (Option.isNone(actor)) break
			const attempt = Option.getOrThrow(placement(actor.value))
			yield* send(seats, actor.value, { kind: "submit", id: id++, attempt })
		}

		const attempt = Option.getOrThrow(roll(seatA))
		yield* send(seats, seatA, { kind: "submit", id: id++, attempt })

		expect(latest(seatB).view.kind).toBe("playing")
		expect(seatA.frames.length).toBeGreaterThan(10)

		for (const frame of seatA.frames) {
			if (frame.message.kind !== "view") continue
			const { view } = frame.message
			expect(view.viewer).toBe("A")

			if (view.kind !== "lobby") expect(view.view.own.id).toBe("A")
			expect(occurrences(frame.text, '"hand"')).toBeLessThanOrEqual(1)
			expect(frame.text).not.toContain('"remaining":[')
		}

		for (const frame of seatB.frames)
			if (frame.message.kind === "view") expect(frame.message.view.viewer).toBe("B")

		for (const seat of seats) seat.socket.close(1000, "done")

		// Reconnect after every socket closed: the room serves B's current view from its record.
		const before = latest(seatB)
		yield* Effect.sleep("500 millis")
		const again = yield* connect(origin, code, "B", b.cookie)
		yield* settled([again], [0])
		const first = latest(again)
		expect(first.version).toBe(before.version)
		expect(first.view.viewer).toBe("B")

		if (first.view.kind === "playing" && before.view.kind === "playing")
			expect(first.view.view.revision).toBe(before.view.view.revision)
		else expect.unreachable("Expected a playing view after reconnect")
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
		const b = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" })
		const both = `${created.cookie}; ${b.cookie}`

		const claim = yield* claimStatus(origin, code, both)
		expect(claim).toEqual({ status: 409, kind: "ambiguous-seat", setCookie: "" })

		const bothRefused = yield* upgradeRefused(origin, code, both)
		expect(bothRefused).toBe(true)

		// Each cookie alone still opens its own seat.
		const aloneRefused = yield* Effect.forEach([created.cookie, b.cookie], cookie =>
			upgradeRefused(origin, code, cookie),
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

		// The host opens the invite link in the same browser and picks seat B.
		const again = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" }, created.cookie)

		expect(again.body.seat).toBe("A")
		expect(again.cookie).toBe("")

		// A stale seat cookie sent before the valid one does not hide the held seat.
		const stale = `settle-seat=${Str.repeat(64)("0")}`

		const shadowed = yield* post(
			origin,
			claimPath(code),
			ClaimedSeat,
			{ seat: "B" },
			`${stale}; ${created.cookie}`,
		)

		expect(shadowed.body.seat).toBe("A")
		expect(shadowed.cookie).toBe("")
		const both = yield* connect(origin, code, "A", `${stale}; ${created.cookie}`)
		yield* settled([both], [0])
		expect(latest(both).view.viewer).toBe("A")
		both.socket.close(1000, "done")

		// The host's cookie still opens seat A, and seat B is still free for someone else.
		const host = yield* connect(origin, code, "A", created.cookie)
		yield* settled([host], [0])
		const lobby = latest(host).view
		expect(lobby.viewer).toBe("A")

		if (lobby.kind === "lobby")
			expect(Array.map(lobby.seats, seat => seat.claimed)).toEqual([true, false, false, false])
		else expect.unreachable("Expected the lobby")
		const b = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" })
		expect(b.body.seat).toBe("B")
		expect(b.cookie).not.toBe("")
		host.socket.close(1000, "done")
	}),
	60_000,
)

test(
	"a seat whose claim reply was lost is reclaimed after the window, and its old cookie then holds nothing",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))
		const created = yield* post(origin, paths.rooms.create(), CreatedRoom, {})
		const { code } = created.body

		// The room records this claim, but its reply is lost: the browser never stores the cookie.
		const lost = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" })
		expect(lost.body.seat).toBe("B")

		// Within the window the unconnected seat stays taken, so a retry takes the next one.
		const inside = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" })
		expect(inside.body.seat).toBe("C")

		yield* Effect.sleep(Duration.sum(reclaimAfter, Duration.seconds(2)))

		// Past the window the retry gets the lowest reclaimable seat back, with a new cookie.
		const retry = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" })
		expect(retry.body.seat).toBe("B")
		expect(retry.cookie).not.toBe("")
		expect(retry.cookie).not.toBe(lost.cookie)

		// The lost cookie no longer opens seat B, and a claim carrying it holds nothing.
		const lostRefused = yield* upgradeRefused(origin, code, lost.cookie)
		expect(lostRefused).toBe(true)
		const stale = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" }, lost.cookie)
		expect(stale.body.seat).toBe("C")
		expect(stale.cookie).not.toBe("")

		// The new cookie opens seat B, and the browser holding it gets B back on a claim.
		const seatB = yield* connect(origin, code, "B", retry.cookie)
		yield* settled([seatB], [0])
		expect(latest(seatB).view.viewer).toBe("B")
		seatB.socket.close(1000, "done")
		const again = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "D" }, retry.cookie)
		expect([again.body.seat, again.cookie]).toEqual(["B", ""])
	}),
	120_000,
)

/**
 * Seat `hash`'s credential as the room last stored it, read straight from the
 * Durable Object's SQLite file under the local state directory, never through
 * the room or its in-memory copy. The value is the record's JSON string,
 * V8-serialized; its ASCII text sits inside the blob unchanged.
 */
const storedCredential = (hash: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem
		const local = ".alchemy/local"

		const folders = yield* fs.readDirectory(local)

		const files = yield* Effect.forEach(Array.filter(folders, Str.endsWith("-GameRoom")), folder =>
			Effect.map(fs.readDirectory(`${local}/${folder}`), names =>
				Array.map(
					Array.filter(names, name => Str.endsWith(".sqlite")(name) && name !== "metadata.sqlite"),
					name => `${local}/${folder}/${name}`,
				),
			),
		)

		for (const file of Array.flatten(files)) {
			const raw = yield* Effect.sync(() => recordIn(file))

			if (Option.isNone(raw) || !Str.includes(hash)(raw.value)) continue

			const json = Option.match(Str.indexOf('{"schema"')(raw.value), {
				onNone: () => raw.value,
				onSome: start => Str.slice(start)(raw.value),
			})

			const read = yield* readStored(Option.some(json))

			if (read.kind !== "ready")
				return yield* Effect.die(new Error(`stored room unreadable: ${file}`))

			return Array.findFirst(read.room.seats, credential => credential.hash === hash)
		}

		return Option.none<SeatCredential>()
	}).pipe(Effect.provide(NodeFileSystem.layer), Effect.orDie)

/** The stored `room` value in one Durable Object SQLite file, as text, if it holds one. */
const recordIn = (file: string): Option.Option<string> => {
	const db = new DatabaseSync(file, { readOnly: true })

	try {
		const blob = db.prepare("select value from _cf_KV where key = 'room'").get()?.value

		return blob instanceof Uint8Array
			? Option.some(new TextDecoder("latin1").decode(blob))
			: Option.none()
	} catch {
		// A file still being created has no record table yet.
		return Option.none()
	} finally {
		db.close()
	}
}

/** The hash the room stores for the secret in a `settle-seat=<secret>` cookie. */
const cookieHash = (cookie: string) =>
	hashSecret(Str.replace(/^settle-seat=/, "")(cookie)).pipe(Effect.provide(cryptoLayer))

test(
	"a seat that opened a socket is stored as connected and never reclaimed, whether its socket is open or closed",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))

		const rooms = yield* Effect.forEach(["open", "closed"] as const, kept =>
			Effect.gen(function* () {
				const created = yield* post(origin, paths.rooms.create(), CreatedRoom, {})
				const { code } = created.body
				const b = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" })
				const seat = yield* connect(origin, code, "B", b.cookie)
				yield* settled([seat], [0])
				expect(latest(seat).view.viewer).toBe("B")

				if (kept === "closed") seat.socket.close(1000, "done")
				const hash = yield* cookieHash(b.cookie)

				return { kept, code, cookie: b.cookie, seat, hash }
			}),
		)

		// The accept is in storage, not only in the room's memory.
		for (const room of rooms) {
			const stored = yield* storedCredential(room.hash)
			expect(Option.map(stored, ({ seat, connected }) => ({ seat, connected }))).toEqual(
				Option.some({ seat: "B", connected: true }),
			)
		}

		yield* Effect.sleep(Duration.sum(reclaimAfter, Duration.seconds(2)))

		for (const room of rooms) {
			const before = room.seat.frames.length
			const stranger = yield* post(origin, claimPath(room.code), ClaimedSeat, { seat: "B" })
			expect({ kept: room.kept, seat: stranger.body.seat }).toEqual({ kept: room.kept, seat: "C" })

			const stored = yield* storedCredential(room.hash)
			expect(Option.map(stored, credential => credential.seat)).toEqual(Option.some("B"))

			const refused = yield* upgradeRefused(origin, room.code, room.cookie)
			expect(refused).toBe(false)

			if (room.kept === "open") {
				// The owner's socket stays seat B's and sees C's claim.
				yield* settled([room.seat], [before])
				expect(latest(room.seat).view.viewer).toBe("B")
				room.seat.socket.close(1000, "done")
			}
		}
	}),
	120_000,
)

test(
	"a second seat's cookie planted only on the socket path lets claims succeed while every upgrade is refused",
	Effect.gen(function* () {
		const { url } = yield* stack
		const origin = Option.getOrThrow(Option.fromNullishOr(url))
		const created = yield* post(origin, paths.rooms.create(), CreatedRoom, {})
		const { code } = created.body
		const b = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" })

		// A cookie scoped to the socket path rides only on the upgrade, never on a claim.
		const onSocket = `${created.cookie}; ${b.cookie}`

		for (let attempt = 0; attempt < 3; attempt++) {
			const claim = yield* post(origin, claimPath(code), ClaimedSeat, { seat: "B" }, created.cookie)
			expect([claim.body.seat, claim.cookie]).toEqual(["A", ""])
			const refused = yield* upgradeRefused(origin, code, onSocket)
			expect(refused).toBe(true)
		}

		const alone = yield* upgradeRefused(origin, code, created.cookie)
		expect(alone).toBe(false)
	}),
	60_000,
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
		const seatB = withBody('{"seat":"B"}')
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
			["a fresh claim", seatB(request("POST", seats)), seated(code, "B", true)],
			// The literal path routes: a percent escape or `;` anywhere in it is not found,
			// even where decoding or cutting at `;` would name a route. These run while seats are free.
			["create with a `;` suffix", request("POST", `${create};x`), refused(404, "not-found")],
			["create with an escaped letter", request("POST", "/api/r%6foms"), refused(404, "not-found")],
			[
				"a percent-encoded code",
				seatB(request("POST", seatsAt(encoded))),
				refused(404, "not-found"),
			],
			[
				"an escaped letter in seats",
				seatB(request("POST", `${roomPaths.scope(code)}/se%61ts`)),
				refused(404, "not-found"),
			],
			["claim with a `;` suffix", seatB(request("POST", `${seats};x`)), refused(404, "not-found")],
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
				seatB(withCookie(host.cookie)(request("POST", seats))),
				seated(code, "A", false),
			],
			[
				"a stale cookie before the host's",
				seatB(withCookie(`${stale}; ${host.cookie}`)(request("POST", seats))),
				seated(code, "A", false),
			],
			[
				"claim from a foreign origin",
				seatB(foreign(request("POST", seats))),
				refused(403, "forbidden-origin"),
			],
			[
				"claim without an origin",
				seatB(fromOrigin("")(request("POST", seats))),
				refused(403, "forbidden-origin"),
			],
			[
				"a body that is not JSON",
				withBody("nope")(request("POST", seats)),
				refused(400, "malformed"),
			],
			["an empty body", withBody("")(request("POST", seats)), refused(400, "malformed")],
			["a body with no seat", withBody("{}")(request("POST", seats)), refused(400, "malformed")],
			[
				"an unknown seat",
				withBody('{"seat":"Z"}')(request("POST", seats)),
				refused(400, "malformed"),
			],
			[
				"a bad body from a foreign origin",
				withBody("nope")(foreign(request("POST", seats))),
				refused(403, "forbidden-origin"),
			],
			[
				"a JSON body sent as text/plain",
				withBody('{"seat":"C"}', "text/plain")(request("POST", seats)),
				seated(code, "C", true),
			],
			[
				"a body with an extra field",
				withBody('{"seat":"D","extra":1}')(request("POST", seats)),
				seated(code, "D", true),
			],
			["claim in a full room", seatB(request("POST", seats)), refused(409, "seat-taken")],
			[
				"claim in an unknown room",
				seatB(request("POST", claimPath(Str.repeat(26)("a")))),
				refused(404, "no-room"),
			],
			["a malformed code", seatB(request("POST", malformed)), refused(404, "not-found")],
			[
				"an upper-case code",
				seatB(request("POST", seatsAt(Str.toUpperCase(code)))),
				refused(404, "not-found"),
			],
			[
				"a malformed code from a foreign origin",
				seatB(foreign(request("POST", malformed))),
				refused(404, "not-found"),
			],
			["GET on claim", request("GET", seats), refused(404, "not-found")],
			["DELETE on claim", request("DELETE", seats), refused(404, "not-found")],
			[
				"claim with a trailing slash",
				seatB(request("POST", `${seats}/`)),
				refused(404, "not-found"),
			],
			[
				"claim with an extra segment",
				seatB(request("POST", `${seats}/x`)),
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
		yield* post(site, startedSeats, ClaimedSeat, { seat: "B" })
		yield* post(site, startedSeats, ClaimedSeat, { seat: "C" })
		const starter = yield* connect(site, started.body.code, "A", started.cookie)
		yield* settled([starter], [0])
		yield* send([starter], starter, { kind: "start", id: id++ })
		starter.socket.close(1000, "done")
		const late = yield* exchange(site, seatB(request("POST", startedSeats)))
		expect(late).toEqual(refused(409, "started"))

		const held = yield* exchange(
			site,
			seatB(withCookie(started.cookie)(request("POST", startedSeats))),
		)

		expect(held).toEqual(seated(started.body.code, "A", false))
	}),
	120_000,
)
