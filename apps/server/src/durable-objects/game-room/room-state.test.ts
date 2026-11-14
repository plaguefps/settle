import {
	CardVector,
	projectDraw,
	projectSetup,
	type SeatId,
	type SetupAttempt,
	type TurnAttempt,
} from "@settle/game-engine"
import { createBaseBoard, Resource } from "@settle/game-model"
import { type ClientMessage, ServerFrame, ServerMessage } from "@settle/protocol"
import { Array, Duration, Effect, Layer, Option, Result, Schema, String as Str } from "effect"
import { TestClock } from "effect/testing"
import { describe, expect, it } from "vite-plus/test"
import {
	claimNow,
	claimSeat,
	heldSeat,
	createRoom,
	legacyRoomVersion,
	markConnected,
	reclaimAfter,
	Entropy,
	readStored,
	type RoomState,
	RoomState as RoomStateSchema,
	seatOf,
	settle,
	step,
	StoredRoom,
	storedRoomVersion,
	viewFor,
	writeStored,
} from "./room-state"

const board = await Effect.runPromise(createBaseBoard({ seed: 77 }))

const hashOf = (seat: SeatId) => Str.padStart(64, "0")(Str.toLowerCase(seat))

const zero = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

const one = (resource: Resource) => ({ ...zero, [resource]: 1 })

const random = (seed: number) => {
	let state = seed >>> 0

	return (bound: number) => {
		state = (state + 0x6d2b79f5) >>> 0
		let value = Math.imul(state ^ (state >>> 15), state | 1)
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61)

		return (((value ^ (value >>> 14)) >>> 0) % bound) | 0
	}
}

const entropy = (seed: number) => {
	const next = random(seed)

	return Layer.succeed(Entropy, { below: bound => Effect.sync(() => next(bound)) })
}

const roomEqual = Schema.toEquivalence(RoomStateSchema)

const unwrap = <A, E>(result: Result.Result<A, E>): A => {
	// A rejected fixture step must fail the suite.
	if (Result.isFailure(result)) throw new Error("Rejected fixture step", { cause: result.failure })

	return result.success
}

/** A lobby holding exactly `seats`, built directly so a test can hold a roster claims cannot reach. */
const lobby = (seats: readonly SeatId[]): RoomState => {
	const room = createRoom({ board, hash: hashOf("A"), now: 0 })

	return room.kind !== "lobby"
		? room
		: {
				...room,
				version: seats.length - 1,
				seats: Array.map(seats, seat => ({
					seat,
					hash: hashOf(seat),
					claimedAt: 0,
					connected: true,
				})),
			}
}

/** `seat` names the seat the request asks for; the room assigns the lowest free one. */
const claim = (room: RoomState, _seat: SeatId, hash: string, held: ReadonlyArray<string> = []) =>
	claimSeat({ room, hash, held, now: 0 })

let nextId = 1

const message = (attempt: SetupAttempt | TurnAttempt): ClientMessage => ({
	kind: "submit",
	id: nextId++,
	attempt,
})

const seatsOf = (room: RoomState) => Array.map(room.seats, credential => credential.seat)

/** Every attempt each seat's own view offers, as the client would capture them. */
type Offer = { readonly seat: SeatId; readonly attempt: SetupAttempt | TurnAttempt }

const offered = (room: RoomState): ReadonlyArray<Offer> =>
	Array.flatMap(seatsOf(room), (seat): ReadonlyArray<Offer> => {
		const view = viewFor({ room, viewer: seat })

		if (view.kind === "placing") {
			const { progress } = view.view

			if (progress.kind === "settlement")
				return Array.map(progress.legalVertices.slice(0, 3), vertex => ({
					seat,
					attempt: { expected: progress.expected, seat, placement: { kind: "settlement", vertex } },
				}))

			if (progress.kind === "road")
				return Array.map(progress.legalEdges.slice(0, 3), edge => ({
					seat,
					attempt: { expected: progress.expected, seat, placement: { kind: "road", edge } },
				}))

			return []
		}

		if (view.kind !== "playing") return []
		const { turn, own } = view.view

		const attempts: TurnAttempt[] = (() => {
			switch (turn.kind) {
				case "awaiting-roll":
					return [turn.roll, ...turn.plays]
				case "actions":
					return [
						...turn.builds,
						...turn.maritime.slice(0, 2),
						turn.endTurn,
						...Option.toArray(turn.buy),
						...turn.plays,
						...Array.flatMap(turn.proposals.slice(0, 1), context =>
							Array.map(
								Array.filter(Resource.literals, resource => own.hand[resource] > 0).slice(0, 1),
								give => ({
									kind: "propose-trade" as const,
									expected: context.expected,
									to: context.to,
									terms: { give: one(give), receive: one(give === "ore" ? "grain" : "ore") },
								}),
							),
						),
					]
				case "discarding": {
					const left = { ...own.hand }
					const cards = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

					for (let count = 0; count < turn.required; count++) {
						// A discard actor holds at least twice the required count.
						const resource = Option.getOrThrow(
							Array.findFirst(
								["brick", "lumber", "wool", "grain", "ore"] as const,
								r => left[r] > 0,
							),
						)

						left[resource]--
						cards[resource]++
					}

					return [{ kind: "discard", expected: turn.expected, cards }]
				}

				case "moving-robber":
					return turn.moves.slice(0, 3)
				case "choosing-victim":
					return [...turn.choices]
				case "free-roads":
					return turn.roads.slice(0, 2)
				case "responding":
					return [...Option.toArray(turn.accept), turn.close]
				case "offering":
					return [turn.close]
				default:
					return []
			}
		})()

		return Array.map(attempts, attempt => ({ seat, attempt }))
	})

const kindOf = (attempt: SetupAttempt | TurnAttempt) =>
	"placement" in attempt ? `place-${attempt.placement.kind}` : attempt.kind

/**
 * A deterministic walk through lobby, placement, and play, applying offered
 * attempts. It records which kinds were attempted and accepted, so a kind the
 * room always rejects fails the suite instead of being skipped.
 */
const walk = (seed: number, seatCount: 3 | 4, steps: number) => {
	const next = random(seed)
	const layer = entropy(seed)
	const seats = (["A", "B", "C", "D"] as const).slice(0, seatCount)
	let room = unwrap(step({ room: lobby(seats), seat: "A", message: { kind: "start", id: 0 } }))
	const states = [room]
	const attempted = new Set<string>()
	const accepted = new Set<string>()
	const draws = new Set<string>()

	for (let count = 0; count < steps; count++) {
		const options = offered(room)

		if (options.length === 0) break
		// Uniform play almost never holds wool, grain, and ore together, so the walk
		// buys whenever it can and sometimes trades with the bank toward a purchase.
		const buy = Array.findFirst(options, option => kindOf(option.attempt) === "buy-development")

		const toward = Array.findFirst(
			options,
			({ attempt }) =>
				!("placement" in attempt) &&
				attempt.kind === "maritime" &&
				(attempt.receive === "wool" || attempt.receive === "grain" || attempt.receive === "ore"),
		)

		const choice = Option.isSome(buy)
			? buy.value
			: Option.isSome(toward) && next(2) === 0
				? toward.value
				: // The option list is nonempty.
					Option.getOrThrow(Array.get(options, next(options.length)))

		const kind = kindOf(choice.attempt)
		attempted.add(kind)
		const result = step({ room, seat: choice.seat, message: message(choice.attempt) })

		if (Result.isFailure(result)) continue
		accepted.add(kind)

		if (result.success.kind === "playing")
			Option.map(projectDraw({ game: result.success.game }), draw => draws.add(draw.kind))
		room = Effect.runSync(settle(result.success).pipe(Effect.provide(layer)))
		states.push(room)
	}

	return { states, attempted, accepted, draws }
}

const walks = [walk(5, 3, 600), walk(6, 4, 600), walk(7, 3, 600)]

const states = Array.flatMap(walks, each => each.states)

describe("room walk", () => {
	it("accepts at least one attempt of every kind it tries", () => {
		for (const { attempted, accepted } of walks)
			for (const kind of attempted) expect(accepted, kind).toContain(kind)
	})

	it("reaches a discard, a theft, and a held development card", () => {
		const phases = new Set(
			Array.flatMap(states, room =>
				room.kind === "playing" && room.game.progress.kind === "running"
					? [room.game.progress.activity.kind]
					: [],
			),
		)

		expect(phases).toContain("discarding")
		expect(new Set(Array.flatMap(walks, each => [...each.draws]))).toContain("theft-pending")
		expect(
			Array.some(states, room =>
				room.kind === "playing"
					? Array.some(
							room.game.seats,
							seat => seat.development.ready.length + seat.development.new.length > 0,
						)
					: false,
			),
		).toBe(true)
	})
})

describe("room view values", () => {
	const encodeFrame = Schema.encodeSync(ServerFrame)
	const decodeFrame = Schema.decodeSync(ServerFrame)
	const handEqual = Schema.toEquivalence(CardVector)

	it("sends each seat exactly its own true hand and held cards, and no other seat's", () => {
		let compared = 0
		let differing = 0
		let held = 0

		for (const room of states)
			for (const viewer of seatsOf(room)) {
				const received = decodeFrame(
					encodeFrame({ kind: "view", version: room.version, view: viewFor({ room, viewer }) }),
				)

				// Every frame built here is a view.
				if (received.kind !== "view") throw new Error("Expected a view frame")
				const { view } = received

				if (view.kind === "lobby") continue

				const truth =
					room.kind === "playing"
						? Array.map(room.game.seats, seat => ({
								id: seat.id,
								hand: seat.hand,
								ready: seat.development.ready,
								fresh: seat.development.new,
							}))
						: room.kind === "placing"
							? Array.map(projectSetup(room.setup).seats, seat => ({
									id: seat.id,
									hand: seat.hand,
									ready: [],
									fresh: [],
								}))
							: []

				// The roster holds the viewer.
				const own = Option.getOrThrow(Array.findFirst(truth, seat => seat.id === viewer))
				expect(view.view.own.hand).toEqual(own.hand)
				compared++

				if (view.kind === "playing") {
					expect(view.view.own.development.ready).toEqual(own.ready)
					expect(view.view.own.development.new).toEqual(own.fresh)

					if (own.ready.length + own.fresh.length > 0) held++
				}

				for (const other of truth) {
					const count = Array.reduce(Resource.literals, 0, (sum, r) => sum + other.hand[r])

					const listedSeats: ReadonlyArray<{ readonly id: SeatId; readonly handCount: number }> =
						view.view.seats

					const listed = Option.getOrThrow(
						Array.findFirst(listedSeats, seat => seat.id === other.id),
					)

					expect(listed.handCount).toBe(count)

					if (other.id === viewer || handEqual(other.hand, own.hand)) continue
					differing++
					// Where hands differ, the frame matches only the viewer's own hand.
					expect(handEqual(view.view.own.hand, other.hand)).toBe(false)
				}
			}

		expect(compared).toBeGreaterThan(states.length * 2)
		expect(differing).toBeGreaterThan(compared)
		expect(held).toBeGreaterThan(0)
	})
})

describe("room seat authority", () => {
	it("rejects every offered attempt submitted from another seat, before the engine sees it", () => {
		const kinds = new Set<string>()

		for (const room of states)
			for (const { seat, attempt } of offered(room))
				for (const other of Array.filter(seatsOf(room), candidate => candidate !== seat)) {
					kinds.add(kindOf(attempt))
					const result = step({ room, seat: other, message: message(attempt) })
					expect(result).toEqual(Result.fail({ kind: "wrong-seat" }))
				}

		for (const kind of [
			"place-settlement",
			"place-road",
			"roll",
			"end-turn",
			"build",
			"maritime",
			"propose-trade",
			"close-trade",
			"discard",
			"move-robber",
			"choose-victim",
		])
			expect(kinds).toContain(kind)
	})

	it("rejects a stale or duplicate submit and leaves the state unchanged", () => {
		const reasons = new Set<string>()
		let duplicates = 0

		for (const [index, room] of states.entries()) {
			const next = Array.get(states, index + 1)

			if (Option.isNone(next)) continue
			const following = next.value

			for (const { seat, attempt } of offered(room)) {
				if (Result.isFailure(step({ room, seat, message: message(attempt) }))) continue
				const before = Effect.runSync(writeStored(following))
				const again = step({ room: following, seat, message: message(attempt) })
				expect(Result.isFailure(again)).toBe(true)
				expect(Effect.runSync(writeStored(following))).toBe(before)

				if (Result.isFailure(again)) {
					expect(["setup", "turn", "wrong-phase"]).toContain(again.failure.kind)

					if (again.failure.kind === "setup" || again.failure.kind === "turn")
						reasons.add(again.failure.reason.kind)
				}

				duplicates++

				break
			}
		}

		expect(duplicates).toBeGreaterThan(states.length / 2)
		// Replays of placements and turn attempts fail on their captured tokens.
		expect(reasons).toContain("stale")
		expect(reasons).toContain("stale-token")
	})

	it("rejects a repeated build as stale and keeps one road", () => {
		const layer = entropy(9)
		let found = false

		for (const room of states) {
			const build = Array.findFirst(
				offered(room),
				({ attempt }) => !("placement" in attempt) && attempt.kind === "build",
			)

			if (Option.isNone(build)) continue
			const { seat, attempt } = build.value

			const accepted = unwrap(step({ room, seat, message: message(attempt) }))
			const once = Effect.runSync(settle(accepted).pipe(Effect.provide(layer)))

			const twice = step({ room: once, seat, message: message(attempt) })
			expect(twice).toEqual(Result.fail({ kind: "turn", reason: { kind: "stale-token" } }))
			found = true

			break
		}

		expect(found).toBe(true)
	})

	it("resolves every draw before a state could be stored", () => {
		for (const room of states)
			if (room.kind === "playing") expect(projectDraw({ game: room.game })).toEqual(Option.none())

		expect(Array.some(states, room => room.kind === "playing")).toBe(true)
	})

	it("projects each seat's view for that seat alone", () => {
		const encode = Schema.encodeSync(ServerMessage)

		for (const room of states.slice(0, 80))
			for (const viewer of seatsOf(room)) {
				const view = viewFor({ room, viewer })
				expect(view.viewer).toBe(viewer)

				if (view.kind !== "lobby") expect(view.view.own.id).toBe(viewer)
				expect(() => encode({ kind: "view", version: room.version, view })).not.toThrow()
			}
	})
})

describe("room lobby", () => {
	it("assigns the lowest free seat whatever seat a claim names, so no gap can form", () => {
		const host = createRoom({ board, hash: hashOf("A"), now: 0 })

		const assigned = Array.reduce(
			["D", "D", "B"] as const,
			{ room: host, seats: Array.empty<SeatId>() },
			(state, named, index) => {
				const claimed = unwrap(claim(state.room, named, Str.padStart(64, "0")(`e${index}`)))

				return { room: claimed.room, seats: [...state.seats, claimed.seat] }
			},
		)

		expect(assigned.seats).toEqual(["B", "C", "D"])
		expect(claim(assigned.room, "B", Str.padStart(64, "0")("ff"))).toEqual(
			Result.fail({ kind: "seat-taken" }),
		)
		expect(
			Result.isSuccess(step({ room: assigned.room, seat: "A", message: { kind: "start", id: 1 } })),
		).toBe(true)
	})

	it("lets each seat be claimed once", () => {
		const room = lobby(["A", "B"])
		expect(claim(room, "B", hashOf("B"))).toEqual(Result.fail({ kind: "seat-taken" }))
		expect(claim(lobby(["A", "B", "C", "D"]), "C", Str.padStart(64, "0")("e"))).toEqual(
			Result.fail({ kind: "seat-taken" }),
		)
		const claimed = unwrap(claim(room, "C", hashOf("C")))
		expect(claimed.fresh).toBe(true)
		expect(claimed.room.version).toBe(room.version + 1)
		expect(seatOf({ room: claimed.room, hash: hashOf("C") })).toEqual(Option.some("C"))
		expect(seatOf({ room: claimed.room, hash: hashOf("D") })).toEqual(Option.none())
	})

	it("keeps the host's seat when the host claims again from the same browser", () => {
		const room = createRoom({ board, hash: hashOf("A"), now: 0 })

		// Before the fix, this claim issued a new secret for seat B. The browser's
		// cookie was overwritten, seat A became unreachable, and start was impossible.
		const again = unwrap(claim(room, "B", hashOf("B"), [hashOf("A")]))
		expect(again).toEqual({ room, seat: "A", fresh: false })
		expect(seatOf({ room: again.room, hash: hashOf("A") })).toEqual(Option.some("A"))

		const others = Array.reduce(["B", "C"] as const, again.room, (current, seat) => {
			const fresh = unwrap(claim(current, seat, hashOf(seat)))
			expect(fresh.fresh).toBe(true)

			return fresh.room
		})

		expect(
			Result.isSuccess(step({ room: others, seat: "A", message: { kind: "start", id: 2 } })),
		).toBe(true)
	})

	it("treats a stale or foreign cookie as no seat and allows a fresh claim", () => {
		const room = lobby(["A", "B"])
		const fresh = unwrap(claim(room, "C", hashOf("C"), [hashOf("D")]))
		expect(fresh.fresh).toBe(true)
		expect(fresh.seat).toBe("C")
	})

	it("returns the held seat when any of several carried cookies is valid", () => {
		const room = lobby(["A", "B"])
		const foreign = Str.padStart(64, "f")("")

		for (const held of [
			[foreign, hashOf("B")],
			[hashOf("B"), foreign],
			[foreign, foreign, hashOf("B")],
		])
			expect(claim(room, "C", hashOf("C"), held)).toEqual(
				Result.succeed({ room, seat: "B", fresh: false }),
			)

		expect(heldSeat({ room, held: [foreign, hashOf("A")] })).toEqual(
			Result.succeed(Option.some("A")),
		)
		expect(heldSeat({ room, held: [foreign] })).toEqual(Result.succeed(Option.none()))
		expect(heldSeat({ room, held: [hashOf("A"), hashOf("A")] })).toEqual(
			Result.succeed(Option.some("A")),
		)
		expect(unwrap(claim(room, "C", hashOf("C"), [foreign, foreign])).fresh).toBe(true)
	})

	it("refuses a request whose cookies match two different seats", () => {
		const room = lobby(["A", "B"])
		const ambiguous = Result.fail({ kind: "ambiguous-seat" })

		expect(heldSeat({ room, held: [hashOf("A"), hashOf("B")] })).toEqual(ambiguous)
		expect(claim(room, "C", hashOf("C"), [hashOf("B"), hashOf("A")])).toEqual(ambiguous)

		const started = unwrap(
			step({ room: lobby(["A", "B", "C"]), seat: "A", message: { kind: "start", id: 4 } }),
		)

		expect(claim(started, "D", hashOf("D"), [hashOf("A"), hashOf("C")])).toEqual(ambiguous)
	})

	it("returns a held seat after the game starts", () => {
		const started = unwrap(
			step({ room: lobby(["A", "B", "C"]), seat: "A", message: { kind: "start", id: 3 } }),
		)

		expect(claim(started, "D", hashOf("D"), [hashOf("B")])).toEqual(
			Result.succeed({ room: started, seat: "B", fresh: false }),
		)
		expect(claim(started, "D", hashOf("D"))).toEqual(Result.fail({ kind: "started" }))
	})

	it("starts only with three or four claimed seats, by the host", () => {
		const start = { kind: "start", id: 1 } as const
		expect(step({ room: lobby(["A"]), seat: "A", message: start })).toEqual(
			Result.fail({ kind: "roster" }),
		)
		expect(step({ room: lobby(["A", "B"]), seat: "A", message: start })).toEqual(
			Result.fail({ kind: "roster" }),
		)
		expect(step({ room: lobby(["A", "B", "D"]), seat: "A", message: start })).toEqual(
			Result.fail({ kind: "roster" }),
		)
		expect(step({ room: lobby(["A", "B", "C"]), seat: "B", message: start })).toEqual(
			Result.fail({ kind: "not-host" }),
		)

		for (const seats of [
			["A", "B", "C"],
			["A", "B", "C", "D"],
		] as const) {
			const room = unwrap(step({ room: lobby(seats), seat: "A", message: start }))
			expect(room.kind).toBe("placing")

			if (room.kind === "placing") expect(room.setup.seatCount).toBe(seats.length)
			expect(step({ room, seat: "A", message: start })).toEqual(
				Result.fail({ kind: "wrong-phase" }),
			)
			expect(claim(room, "D", hashOf("D"))).toEqual(Result.fail({ kind: "started" }))
		}
	})

	it("decodes a persisted state back to an equal state", () => {
		const roundTrip = (room: RoomState) =>
			Effect.runSync(Effect.flatMap(writeStored(room), text => readStored(Option.some(text))))

		for (const kind of ["placing", "playing"] as const) {
			// Every walk passes through placement into play.
			const room = Option.getOrThrow(Array.findLast(states, candidate => candidate.kind === kind))
			const read = roundTrip(room)
			expect(read.kind).toBe("ready")

			if (read.kind === "ready") expect(roomEqual(read.room, room)).toBe(true)
		}

		const read = roundTrip(lobby(["A", "B"]))
		expect(read.kind === "ready" && roomEqual(read.room, lobby(["A", "B"]))).toBe(true)
	})
})

describe("room seat reclamation", () => {
	const window = Duration.toMillis(reclaimAfter)
	const claimedAt = 1_000_000

	/** A lobby with A to `last` claimed at `claimedAt`; `connected` names the seats that ever had a socket. */
	const pending = (seats: readonly SeatId[], connected: readonly SeatId[] = ["A"]): RoomState => {
		const room = lobby(seats)

		return {
			...room,
			seats: Array.map(room.seats, credential => ({
				...credential,
				claimedAt,
				connected: connected.includes(credential.seat),
			})),
		}
	}

	const fresh = Str.padStart(64, "0")("ee")

	const claimAt = (room: RoomState, elapsed: number, held: ReadonlyArray<string> = []) =>
		claimSeat({ room, hash: fresh, held, now: claimedAt + elapsed })

	const started = (connected: readonly SeatId[]) =>
		unwrap(
			step({
				room: pending(["A", "B", "C"], connected),
				seat: "A",
				message: { kind: "start", id: 9 },
			}),
		)

	const table: ReadonlyArray<
		readonly [string, RoomState, number, ReadonlyArray<string>, Result.Result<SeatId, string>]
	> = [
		[
			"an unconnected B inside the window stays taken",
			pending(["A", "B"]),
			window,
			[],
			Result.succeed("C"),
		],
		[
			"an unconnected B past the window is reclaimed",
			pending(["A", "B"]),
			window + 1,
			[],
			Result.succeed("B"),
		],
		[
			"a reclaimable B is preferred over a free C",
			pending(["A", "B", "C"], ["A", "C"]),
			window + 1,
			[],
			Result.succeed("B"),
		],
		[
			"the lowest reclaimable seat goes first",
			pending(["A", "B", "C", "D"], ["A", "B"]),
			window + 1,
			[],
			Result.succeed("C"),
		],
		[
			"a B that ever connected is never reclaimed",
			pending(["A", "B"], ["A", "B"]),
			window * 10,
			[],
			Result.succeed("C"),
		],
		[
			"the host's seat is never reclaimed",
			pending(["A", "B", "C", "D"], ["B", "C", "D"]),
			window * 10,
			[],
			Result.fail("seat-taken"),
		],
		[
			"a full connected room stays full",
			pending(["A", "B", "C", "D"], ["A", "B", "C", "D"]),
			window * 10,
			[],
			Result.fail("seat-taken"),
		],
		[
			"no seat is reclaimed once the game has started",
			started(["A"]),
			window * 10,
			[],
			Result.fail("started"),
		],
		[
			"the browser holding B gets B back, with no new secret",
			pending(["A", "B"]),
			window * 10,
			[hashOf("B")],
			Result.succeed("B"),
		],
		[
			"a browser holding C gets C back, though B is reclaimable",
			pending(["A", "B", "C"], ["A", "C"]),
			window * 10,
			[hashOf("C")],
			Result.succeed("C"),
		],
		[
			"cookies for two seats are still ambiguous",
			pending(["A", "B"]),
			window * 10,
			[hashOf("A"), hashOf("B")],
			Result.fail("ambiguous-seat"),
		],
	]

	it.each(table)("%s", (_label, room, elapsed, held, expected) => {
		const claimed = claimAt(room, elapsed, held)

		expect(
			Result.map(
				Result.mapError(claimed, refusal => refusal.kind),
				outcome => outcome.seat,
			),
		).toEqual(expected)
	})

	it("replaces a reclaimed seat's hash, so its old cookie then holds nothing", () => {
		const room = pending(["A", "B", "C"], ["A", "C"])
		const reclaimed = unwrap(claimAt(room, window + 1))

		expect(reclaimed.fresh).toBe(true)
		expect(reclaimed.room.version).toBe(room.version + 1)
		expect(seatsOf(reclaimed.room)).toEqual(["A", "B", "C"])
		expect(seatOf({ room: reclaimed.room, hash: fresh })).toEqual(Option.some("B"))
		expect(seatOf({ room: reclaimed.room, hash: hashOf("B") })).toEqual(Option.none())
		expect(heldSeat({ room: reclaimed.room, held: [hashOf("B")] })).toEqual(
			Result.succeed(Option.none()),
		)

		const credential = Array.findFirst(reclaimed.room.seats, claimed => claimed.seat === "B")
		expect(credential).toEqual(
			Option.some({ seat: "B", hash: fresh, claimedAt: claimedAt + window + 1, connected: false }),
		)

		// A claim carrying only the old cookie is a fresh claim for the next free seat.
		const stale = unwrap(
			claimSeat({
				room: reclaimed.room,
				hash: Str.padStart(64, "0")("dd"),
				held: [hashOf("B")],
				now: claimedAt + window + 2,
			}),
		)

		expect([stale.seat, stale.fresh]).toEqual(["D", true])
	})

	it("returns a probe's held seat first, so a valid cookie never reclaims another seat", () => {
		// B and C are both past the window and never connected; the browser holding C probes.
		const room = pending(["A", "B", "C"])
		const probe = claimAt(room, window * 10, [hashOf("C")])

		expect(probe).toEqual(Result.succeed({ room, seat: "C", fresh: false }))
		expect(seatOf({ room, hash: hashOf("B") })).toEqual(Option.some("B"))
	})

	it("marks a seat connected once, without touching the version or the view", () => {
		const room = pending(["A", "B"])
		const marked = Option.getOrThrow(markConnected({ room, seat: "B" }))

		expect(marked.version).toBe(room.version)
		expect(viewFor({ room: marked, viewer: "B" })).toEqual(viewFor({ room, viewer: "B" }))
		expect(Array.map(marked.seats, credential => credential.connected)).toEqual([true, true])
		expect(markConnected({ room: marked, seat: "B" })).toEqual(Option.none())
		expect(markConnected({ room: marked, seat: "C" })).toEqual(Option.none())
		expect(unwrap(claimAt(marked, window * 10)).seat).toBe("C")
	})

	it("reads time from the room's clock", () => {
		const room = createRoom({ board, hash: hashOf("A"), now: 0 })

		const claimed = Effect.gen(function* () {
			const first = yield* Effect.map(claimNow({ room, hash: hashOf("B"), held: [] }), unwrap)
			yield* TestClock.adjust(reclaimAfter)
			const inside = yield* claimNow({ room: first.room, hash: hashOf("C"), held: [] })
			yield* TestClock.adjust(Duration.millis(1))
			const past = yield* claimNow({ room: first.room, hash: hashOf("D"), held: [] })

			return Array.map([first, unwrap(inside), unwrap(past)], outcome => outcome.seat)
		}).pipe(Effect.provide(TestClock.layer()))

		return Effect.runPromise(claimed).then(seats => expect(seats).toEqual(["B", "C", "B"]))
	})
})

describe("room storage", () => {
	const read = (raw: Option.Option<string>) => Effect.runSync(readStored(raw))
	const room = lobby(["A", "B"])
	const valid = Effect.runSync(writeStored(room))

	it("reads nothing as missing", () => {
		expect(read(Option.none())).toEqual({ kind: "missing" })
	})

	it("fails closed on an undecodable or unknown-version record", () => {
		const reencode = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))

		const planted = [
			"{not json",
			"null",
			'"room"',
			reencode({ room: Schema.encodeSync(Schema.toCodecJson(RoomStateSchema))(room) }),
			Str.replace(`"schema":${storedRoomVersion}`, `"schema":${storedRoomVersion + 1}`)(valid),
			reencode({ schema: storedRoomVersion, room: { kind: "lobby", version: -1 } }),
		]

		for (const text of planted)
			expect(read(Option.some(text)), Str.slice(0, 40)(text)).toEqual({ kind: "unavailable" })

		expect(read(Option.some(valid)).kind).toBe("ready")
		expect(Schema.decodeSync(StoredRoom)(valid).schema).toBe(storedRoomVersion)
	})

	it("reads a version 1 record and treats every seat it holds as connected", () => {
		// The same lobby in the version 1 layout: no claim time and no connection flag.
		const legacy = Str.replace(
			`"schema":${storedRoomVersion}`,
			`"schema":${legacyRoomVersion}`,
		)(Str.replaceAll(',"claimedAt":0,"connected":true', "")(valid))

		expect(Str.includes("claimedAt")(legacy)).toBe(false)

		const migrated = read(Option.some(legacy))

		// A version 1 record must still load.
		if (migrated.kind !== "ready") throw new Error("Expected the legacy record to load")

		expect(migrated.room.seats).toEqual([
			{ seat: "A", hash: hashOf("A"), claimedAt: 0, connected: true },
			{ seat: "B", hash: hashOf("B"), claimedAt: 0, connected: true },
		])
		expect(
			claimSeat({ room: migrated.room, hash: Str.padStart(64, "0")("ee"), held: [], now: 1e12 }),
		).toEqual(
			Result.succeed({
				room: {
					...migrated.room,
					version: migrated.room.version + 1,
					seats: [
						...migrated.room.seats,
						{ seat: "C", hash: Str.padStart(64, "0")("ee"), claimedAt: 1e12, connected: false },
					],
				},
				seat: "C",
				fresh: true,
			}),
		)

		// The next write uses the current layout.
		expect(Schema.decodeSync(StoredRoom)(Effect.runSync(writeStored(migrated.room))).schema).toBe(
			storedRoomVersion,
		)

		// A version 2 tag on version 1 seats fails closed.
		expect(read(Option.some(Str.replaceAll(',"claimedAt":0,"connected":true', "")(valid)))).toEqual(
			{ kind: "unavailable" },
		)

		// A version 1 tag reads only the version 1 fields, so any seat in it counts as connected.
		const relabelled = read(
			Option.some(
				Str.replace(
					`"schema":${storedRoomVersion}`,
					`"schema":${legacyRoomVersion}`,
				)(Str.replaceAll('"connected":true', '"connected":false')(valid)),
			),
		)

		expect(
			relabelled.kind === "ready" &&
				Array.every(relabelled.room.seats, credential => credential.connected),
		).toBe(true)
	})

	it("rebuilds a room from storage that serves a reconnecting seat its current view", () => {
		const encode = Schema.encodeSync(ServerFrame)

		for (const live of Array.filter(states, (_, index) => index % 25 === 0)) {
			const rebuilt = read(Option.some(Effect.runSync(writeStored(live))))

			// A record the room wrote always reads back.
			if (rebuilt.kind !== "ready") throw new Error("Expected a stored room")

			for (const viewer of seatsOf(live)) {
				const before = viewFor({ room: live, viewer })
				const after = viewFor({ room: rebuilt.room, viewer })
				expect(rebuilt.room.version).toBe(live.version)
				expect(encode({ kind: "view", version: rebuilt.room.version, view: after })).toBe(
					encode({ kind: "view", version: live.version, view: before }),
				)
			}
		}
	})
})
