import {
	Activity,
	CardVector,
	Game,
	projectDraw,
	projectSetup,
	SeatId,
	type SetupAttempt,
	type TurnAttempt,
} from "@settle/game-engine"
import { Board, createBaseBoard, Resource } from "@settle/game-model"
import { type ClientMessage, LastAction, ServerFrame, ServerMessage } from "@settle/protocol"
import { Array, Effect, Layer, Option, Record, Result, Schema, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { absentOf, botsOf, LegacyRoomClock, mainOf, overBotsOf, withAbsent } from "./clock"
import {
	claimSeat,
	heldSeat,
	holds,
	createRoom,
	Entropy,
	readStored,
	Playing,
	type RoomState,
	RoomState as RoomStateSchema,
	seatOf,
	settle,
	socketFate,
	SocketSeat,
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

const occurrencesOf = (text: string, needle: string) => Str.split(needle)(text).length - 1

const unwrap = <A, E>(result: Result.Result<A, E>): A => {
	// A rejected fixture step must fail the suite.
	if (Result.isFailure(result)) throw new Error("Rejected fixture step", { cause: result.failure })

	return result.success
}

/** A lobby holding exactly `seats`, built directly so a test can hold a roster claims cannot reach. */
const lobby = (seats: readonly SeatId[]): RoomState => {
	const room = createRoom({ board, hash: hashOf("A") })

	return room.kind !== "lobby"
		? room
		: {
				...room,
				version: seats.length - 1,
				seats: Array.map(seats, seat => ({
					kind: "player",
					seat,
					hash: hashOf(seat),
					overBot: false,
				})),
			}
}

/** `seat` names the seat the request asks for; the room assigns the lowest free one. */
const claim = (room: RoomState, _seat: SeatId, hash: string, held: ReadonlyArray<string> = []) =>
	claimSeat({ room, hash, held })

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
	/** The seat, kind, and attempt that produced each state after the first. */
	const taken: Array<Offer & { readonly kind: string }> = []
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
		taken.push({ ...choice, kind })
	}

	return { states, taken, attempted, accepted, draws }
}

const walks = [walk(5, 3, 600), walk(6, 4, 600), walk(7, 3, 600)]

const states = Array.flatMap(walks, each => each.states)

const hand = (cards: Partial<Record<Resource, number>>) => ({ ...zero, ...cards })

/** Server randomness that rolls 3 and 4, a seven, then draws index zero. */
const sevenLayer = () => {
	const faces = [2, 3]

	return Layer.succeed(Entropy, { below: () => Effect.sync(() => faces.shift() ?? 0) })
}

/**
 * A playing room right after a seven that the first two seats after the roller
 * owe a discard for, with the roller holding two cards. `discards` holds each
 * owing seat's discard as its own view offered it, in roster order, captured
 * before anyone discarded.
 */
const sharedWindow = (seatCount: 3 | 4) => {
	const before = Option.getOrThrow(
		Array.findFirst(
			Option.getOrThrow(
				Array.findFirst(walks, each => seatsOf(each.states[0]!).length === seatCount),
			).states,
			room =>
				room.kind === "playing" &&
				room.game.progress.kind === "running" &&
				room.game.progress.activity.kind === "ready" &&
				room.game.progress.turn.timing.kind === "before-roll",
		),
	)

	// The search above found a playing room.
	if (before.kind !== "playing") throw new Error("Expected a playing room")
	const roller = before.game.progress.turn.seat
	const others = Array.filter(seatsOf(before), seat => seat !== roller)
	const owing = others.slice(0, 2)

	const hands: Record<SeatId, ReturnType<typeof hand>> = {
		A: hand({ ore: 1 }),
		B: hand({ ore: 1 }),
		C: hand({ ore: 1 }),
		D: hand({ ore: 1 }),
		[roller]: hand({ lumber: 1, ore: 1 }),
		[Array.getUnsafe(owing, 0)]: hand({ lumber: 5, wool: 4 }),
		[Array.getUnsafe(owing, 1)]: hand({ grain: 6, brick: 6 }),
	}

	const ready: RoomState = {
		...before,
		game: Game.make({
			...before.game,
			seats: Array.map(before.game.seats, seat => ({ ...seat, hand: hands[seat.id] })),
		}),
	}

	const view = viewFor({ room: ready, viewer: roller })

	// The search above found a seat awaiting its roll.
	if (view.kind !== "playing" || view.view.turn.kind !== "awaiting-roll")
		throw new Error("Expected a roll")
	const rolled = unwrap(step({ room: ready, seat: roller, message: message(view.view.turn.roll) }))
	const opened = Effect.runSync(settle(rolled).pipe(Effect.provide(sevenLayer())))

	const discards = Array.map(owing, seat => {
		const own = viewFor({ room: opened, viewer: seat })

		// Every owing seat's own view offers its discard.
		if (own.kind !== "playing" || own.view.turn.kind !== "discarding")
			throw new Error(`Expected seat ${seat} to discard`)
		const { expected, required } = own.view.turn
		const source = seat === Array.getUnsafe(owing, 0) ? { lumber: required } : { grain: required }

		return {
			seat,
			required,
			attempt: { kind: "discard", expected, cards: hand(source) } satisfies TurnAttempt,
		}
	})

	return { opened, roller, owing, discards }
}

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

	it("sends every seat the same last action: only who acted, the public kind of action, and whether the room made it", () => {
		const seen = new Set<string>()

		for (const { states: walked, taken } of walks)
			for (const [index, room] of walked.entries()) {
				const views = Array.map(seatsOf(room), viewer =>
					decodeFrame(
						encodeFrame({
							kind: "view",
							clocks: [],
							absent: [],
							bots: [],
							overBots: [],
							version: room.version,
							view: viewFor({ room, viewer }),
						}),
					),
				)

				for (const view of views) {
					if (view.kind !== "view" || view.view.kind !== "playing") continue
					const cause = Array.get(taken, index - 1)
					const placed = Option.exists(cause, ({ kind }) => Str.startsWith("place-")(kind))

					expect(view.view.action).toEqual(
						placed
							? Option.none()
							: Option.map(cause, ({ seat, kind }) => ({ seat, kind, auto: false })),
					)

					// The encoded field holds the actor, kind, and flag alone: no card, resource or hand.
					expect(Option.map(view.view.action, Record.keys)).toEqual(
						Option.map(view.view.action, () => ["seat", "kind", "auto"]),
					)
					Option.map(view.view.action, ({ kind }) => seen.add(kind))
				}
			}

		for (const kind of ["buy-development", "maritime", "discard", "choose-victim", "end-turn"])
			expect(seen, kind).toContain(kind)
	})

	it("sends each seat exactly its own true hand and held cards, and no other seat's", () => {
		let compared = 0
		let differing = 0
		let held = 0

		for (const room of states)
			for (const viewer of seatsOf(room)) {
				const received = decodeFrame(
					encodeFrame({
						kind: "view",
						clocks: [],
						absent: [],
						bots: [],
						overBots: [],
						version: room.version,
						view: viewFor({ room, viewer }),
					}),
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

describe("room discards", () => {
	const truthOf = (room: RoomState, seat: SeatId) =>
		room.kind === "playing"
			? Option.getOrThrow(Array.findFirst(room.game.seats, each => each.id === seat)).hand
			: zero

	const viewsOf = (room: RoomState) =>
		Array.map(seatsOf(room), viewer => {
			const view = viewFor({ room, viewer })

			// Every fixture room here is playing.
			if (view.kind !== "playing") throw new Error("Expected a playing view")

			return view
		})

	/** Each seat's view holds its own true hand and only counts for every other seat. */
	const private_ = (room: RoomState) => {
		for (const view of viewsOf(room)) {
			expect(view.view.own.id).toBe(view.viewer)
			expect(view.view.own.hand).toEqual(truthOf(room, view.viewer))

			for (const seat of view.view.seats) {
				expect(Record.keys(seat)).not.toContain("hand")
				expect(seat.handCount).toBe(
					Array.reduce(Resource.literals, 0, (sum, r) => sum + truthOf(room, seat.id)[r]),
				)
			}

			const encoded = Schema.encodeSync(ServerFrame)({
				kind: "view",
				clocks: [],
				absent: [],
				bots: [],
				overBots: [],
				version: room.version,
				view,
			})

			expect(occurrencesOf(encoded, '"hand"')).toBe(1)
		}
	}

	for (const seatCount of [3, 4] as const)
		it(`takes both owed discards through the room, the later roster seat first (${seatCount} seats)`, () => {
			const { opened, roller, owing, discards } = sharedWindow(seatCount)
			const [first, second] = [Array.getUnsafe(discards, 0), Array.getUnsafe(discards, 1)]

			for (const view of viewsOf(opened)) {
				expect(view.view.phase).toEqual({ kind: "discarding", seat: roller, dice: [3, 4], owing })
				expect(view.view.turn.kind).toBe(owing.includes(view.viewer) ? "discarding" : "none")
			}

			private_(opened)

			// Another seat's socket cannot send a seat's captured discard.
			for (const { seat, attempt } of discards)
				for (const other of Array.filter(seatsOf(opened), each => each !== seat))
					expect(step({ room: opened, seat: other, message: message(attempt) })).toEqual(
						Result.fail({ kind: "wrong-seat" }),
					)

			const layer = entropy(3)

			const take = (room: RoomState, { seat, attempt }: Offer) =>
				step({ room, seat, message: message(attempt) }).pipe(
					unwrap,
					settle,
					Effect.provide(layer),
					Effect.runSync,
				)

			const afterLater = take(opened, second)

			// After a partial set of discards, each seat still sees only its own hand.
			private_(afterLater)

			for (const view of viewsOf(afterLater)) {
				expect(view.view.phase).toEqual({
					kind: "discarding",
					seat: roller,
					dice: [3, 4],
					owing: [first.seat],
				})
				expect(view.action).toEqual(
					Option.some({ seat: second.seat, kind: "discard", auto: false }),
				)

				if (view.viewer === first.seat)
					// The earlier seat's discard, captured before the later seat acted, is unchanged.
					expect(view.view.turn).toEqual({
						kind: "discarding",
						expected: first.attempt.expected,
						required: first.required,
					})
				else expect(view.view.turn).toEqual({ kind: "none" })
			}

			expect(truthOf(afterLater, second.seat)).toEqual(hand({ grain: 0, brick: 6 }))
			expect(
				step({ room: afterLater, seat: second.seat, message: message(second.attempt) }),
			).toEqual(Result.fail({ kind: "turn", reason: { kind: "wrong-seat" } }))

			// The roller cannot end the turn until the last discard.
			expect(
				step({
					room: afterLater,
					seat: roller,
					message: message({
						kind: "end-turn",
						expected: {
							...first.attempt.expected,
							revision:
								afterLater.kind === "playing"
									? afterLater.game.revision
									: first.attempt.expected.revision,
							seat: roller,
						},
					}),
				}),
			).toEqual(Result.fail({ kind: "turn", reason: { kind: "wrong-phase" } }))

			const closed = take(afterLater, first)

			private_(closed)
			expect(truthOf(closed, first.seat)).toEqual(hand({ lumber: 1, wool: 4 }))

			for (const view of viewsOf(closed)) {
				expect(view.view.phase.kind).toBe("moving-robber")
				expect(view.view.turn.kind).toBe(view.viewer === roller ? "moving-robber" : "none")
			}

			for (const { seat, attempt } of discards)
				expect(step({ room: closed, seat, message: message(attempt) })).toEqual(
					Result.fail({ kind: "turn", reason: { kind: "stale-token" } }),
				)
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

		for (const { states: walked, taken } of walks)
			for (const [index, { seat, attempt }] of taken.entries()) {
				// Each taken attempt produced the state after it.
				const following = Array.getUnsafe(walked, index + 1)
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
			}

		expect(duplicates).toBeGreaterThan(states.length / 2)
		// Replays of placements and turn attempts fail on their captured tokens; a replayed
		// discard fails because its seat no longer owes one, or the window has closed.
		expect(reasons).toContain("stale")
		expect(reasons).toContain("stale-token")
		expect(reasons).toContain("wrong-seat")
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
				expect(() =>
					encode({
						kind: "view",
						clocks: [],
						absent: [],
						bots: [],
						overBots: [],
						version: room.version,
						view,
					}),
				).not.toThrow()
			}
	})
})

describe("room lobby", () => {
	it("assigns the lowest free seat whatever seat a claim names, so no gap can form", () => {
		const host = createRoom({ board, hash: hashOf("A") })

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
		const room = createRoom({ board, hash: hashOf("A") })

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
			writeStored(room).pipe(
				Effect.flatMap(text => readStored(Option.some(text))),
				Effect.runSync,
			)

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

describe("room seat removal", () => {
	const remove = (room: RoomState, seat: SeatId, target: SeatId) =>
		step({ room, seat, message: { kind: "remove", id: 1, seat: target } })

	const start = (room: RoomState) => step({ room, seat: "A", message: { kind: "start", id: 2 } })

	const placing = unwrap(start(lobby(["A", "B", "C"])))

	// Every walk passes through play.
	const playing = Option.getOrThrow(
		Array.findLast(states, candidate => candidate.kind === "playing"),
	)

	const table: ReadonlyArray<
		readonly [string, RoomState, SeatId, SeatId, Result.Result<readonly SeatId[], string>]
	> = [
		["the host removes a taken seat", lobby(["A", "B", "C"]), "A", "B", Result.succeed(["A", "C"])],
		[
			"the host removes the last seat",
			lobby(["A", "B", "C", "D"]),
			"A",
			"D",
			Result.succeed(["A", "B", "C"]),
		],
		[
			"the host cannot remove its own seat",
			lobby(["A", "B"]),
			"A",
			"A",
			Result.fail("not-removable"),
		],
		[
			"the host cannot remove an open seat",
			lobby(["A", "B"]),
			"A",
			"C",
			Result.fail("not-removable"),
		],
		[
			"a guest cannot remove another guest",
			lobby(["A", "B", "C"]),
			"B",
			"C",
			Result.fail("not-host"),
		],
		["a guest cannot remove itself", lobby(["A", "B", "C"]), "B", "B", Result.fail("not-host")],
		["a guest cannot remove the host", lobby(["A", "B", "C"]), "C", "A", Result.fail("not-host")],
		[
			"the host removes no original player during placement",
			placing,
			"A",
			"B",
			Result.fail("not-removable"),
		],
		[
			"the host removes no original player during play",
			playing,
			"A",
			"B",
			Result.fail("not-removable"),
		],
		["a guest removes no one during play", playing, "B", "C", Result.fail("not-host")],
	]

	it.each(table)("%s", (_label, room, seat, target, expected) => {
		const removed = remove(room, seat, target)

		expect(
			Result.map(
				Result.mapError(removed, rejection => rejection.kind),
				seatsOf,
			),
		).toEqual(expected)

		if (Result.isSuccess(removed)) expect(removed.success.version).toBe(room.version + 1)
	})

	it("deletes the credential, so the removed cookie holds nothing and the seat is the next joiner's", () => {
		const room = lobby(["A", "B", "C"])
		const removed = unwrap(remove(room, "A", "B"))

		expect(holds({ room, seat: "B", hash: hashOf("B") })).toBe(true)
		expect(holds({ room: removed, seat: "B", hash: hashOf("B") })).toBe(false)
		expect(holds({ room: removed, seat: "C", hash: hashOf("C") })).toBe(true)
		expect(heldSeat({ room: removed, held: [hashOf("B")] })).toEqual(Result.succeed(Option.none()))

		// A claim carrying the removed cookie holds nothing: it is a fresh claim for the lowest free seat.
		const rejoined = unwrap(claim(removed, "D", Str.padStart(64, "0")("e1"), [hashOf("B")]))
		expect([rejoined.seat, rejoined.fresh]).toEqual(["B", true])

		// The old socket's hash does not hold the seat its new owner took.
		expect(holds({ room: rejoined.room, seat: "B", hash: hashOf("B") })).toBe(false)
		expect(viewFor({ room: removed, viewer: "C" })).toMatchObject({
			kind: "lobby",
			seats: [
				{ id: "A", claimed: true },
				{ id: "B", claimed: false },
				{ id: "C", claimed: true },
				{ id: "D", claimed: false },
			],
		})
	})

	it("rejects a second removal of the same seat with no change", () => {
		const once = unwrap(remove(lobby(["A", "B", "C"]), "A", "C"))
		expect(remove(once, "A", "C")).toEqual(Result.fail({ kind: "not-removable" }))
	})

	it("starts only if the roster after a removal still allows it", () => {
		// Removing the last seat keeps A to C contiguous; removing a middle seat leaves a gap.
		expect(Result.isSuccess(start(unwrap(remove(lobby(["A", "B", "C", "D"]), "A", "D"))))).toBe(
			true,
		)
		expect(start(unwrap(remove(lobby(["A", "B", "C", "D"]), "A", "B")))).toEqual(
			Result.fail({ kind: "roster" }),
		)
		expect(start(unwrap(remove(lobby(["A", "B", "C"]), "A", "C")))).toEqual(
			Result.fail({ kind: "roster" }),
		)

		// The next joiner fills the gap, and the game can start.
		const gap = unwrap(remove(lobby(["A", "B", "C", "D"]), "A", "B"))
		const filled = unwrap(claim(gap, "B", Str.padStart(64, "0")("e2")))
		expect(filled.seat).toBe("B")
		expect(Result.isSuccess(start(filled.room))).toBe(true)
	})

	it("rejects removing a player from the lobby once the game has started, and keeps the started roster", () => {
		const started = unwrap(start(lobby(["A", "B", "C"])))
		expect(remove(started, "A", "B")).toEqual(Result.fail({ kind: "not-removable" }))
		expect(seatsOf(started)).toEqual(["A", "B", "C"])

		// A cookie removed before the start holds nothing after it, and cannot claim.
		const before = unwrap(remove(lobby(["A", "B", "C", "D"]), "A", "D"))
		const after = unwrap(start(before))
		expect(heldSeat({ room: after, held: [hashOf("D")] })).toEqual(Result.succeed(Option.none()))
		expect(claim(after, "D", Str.padStart(64, "0")("e3"), [hashOf("D")])).toEqual(
			Result.fail({ kind: "started" }),
		)
	})
})

describe("room bots", () => {
	const addBot = (room: RoomState, seat: SeatId = "A") =>
		step({ room, seat, message: { kind: "add-bot", id: 1 } })

	const remove = (room: RoomState, target: SeatId) =>
		step({ room, seat: "A", message: { kind: "remove", id: 2, seat: target } })

	const start = (room: RoomState) => step({ room, seat: "A", message: { kind: "start", id: 3 } })

	const newcomer = Str.padStart(64, "0")("e9")

	/** A lobby of players at `seats`, then `count` bots the host added. */
	const withBots = (seats: readonly SeatId[], count: number) =>
		Array.reduce(
			Array.makeBy(count, () => "bot"),
			lobby(seats),
			room => unwrap(addBot(room)),
		)

	it("seats a bot in the lowest free seat, and in a gap a removal left", () => {
		const one = unwrap(addBot(lobby(["A"])))
		expect(one.version).toBe(lobby(["A"]).version + 1)
		expect(botsOf(one)).toEqual(["B"])
		expect(botsOf(unwrap(addBot(one)))).toEqual(["B", "C"])

		const gap = unwrap(addBot(lobby(["A", "C", "D"])))
		expect(botsOf(gap)).toEqual(["B"])
		expect(viewFor({ room: gap, viewer: "C" })).toMatchObject({
			kind: "lobby",
			seats: [{ claimed: true }, { claimed: true }, { claimed: true }, { claimed: true }],
		})
	})

	it("refuses a bot from a guest, in a full room, and once the game has started", () => {
		expect(addBot(lobby(["A", "B"]), "B")).toEqual(Result.fail({ kind: "not-host" }))
		expect(addBot(lobby(["A", "B", "C", "D"]))).toEqual(Result.fail({ kind: "full" }))
		expect(addBot(withBots(["A"], 3))).toEqual(Result.fail({ kind: "full" }))

		const started = unwrap(start(withBots(["A"], 2)))
		expect(addBot(started)).toEqual(Result.fail({ kind: "wrong-phase" }))
		expect(addBot(started, "B")).toEqual(Result.fail({ kind: "wrong-phase" }))
	})

	it("lets the host remove a bot, and gives its seat to the next bot or player", () => {
		const room = withBots(["A"], 2)
		const removed = unwrap(remove(room, "B"))
		expect(botsOf(removed)).toEqual(["C"])
		expect(seatsOf(removed)).toEqual(["A", "C"])
		expect(remove(removed, "B")).toEqual(Result.fail({ kind: "not-removable" }))
		expect(botsOf(unwrap(addBot(removed)))).toEqual(["B", "C"])

		const joined = unwrap(claim(removed, "B", newcomer))
		expect(joined.seat).toBe("B")
		expect(botsOf(joined.room)).toEqual(["C"])
		expect(step({ room, seat: "B", message: { kind: "remove", id: 4, seat: "C" } })).toEqual(
			Result.fail({ kind: "not-host" }),
		)
	})

	it("starts with one player and two or three bots, which stay bots in play", () => {
		expect(start(withBots(["A"], 1))).toEqual(Result.fail({ kind: "roster" }))

		for (const count of [2, 3] as const) {
			const room = unwrap(start(withBots(["A"], count)))
			expect(room.kind === "placing" ? room.setup.seatCount : 0).toBe(count + 1)
			expect(botsOf(room)).toEqual((["B", "C", "D"] as const).slice(0, count))
			expect(absentOf(room)).toEqual([])
		}
	})

	it("seats joiners in a free seat before any bot's, and lets no credential hold a bot's seat", () => {
		const room = withBots(["A"], 2)
		const joined = unwrap(claim(room, "B", newcomer))
		expect(joined.seat).toBe("D")
		expect(overBotsOf(joined.room)).toEqual([])

		// No credential reaches a bot's seat, whatever seat it names.
		for (const bot of ["B", "C"] as const)
			for (const hash of [hashOf("A"), hashOf("B"), newcomer]) {
				expect(holds({ room: joined.room, seat: bot, hash })).toBe(false)
				expect(socketFate({ room: joined.room, seat: bot, hash })).toBe("removed")
			}

		expect(seatOf({ room, hash: hashOf("B") })).toEqual(Option.none())
		expect(heldSeat({ room: joined.room, held: [hashOf("B"), newcomer] })).toEqual(
			Result.succeed(Option.some("D")),
		)
	})
})

describe("a bot's seat a player takes", () => {
	const newcomer = Str.padStart(64, "0")("e9")

	const remove = (room: RoomState, target: SeatId, from: SeatId = "A") =>
		step({ room, seat: from, message: { kind: "remove", id: 1, seat: target } })

	/** `room` with bots in `bots`, and every other seat as it was. */
	const withBotsIn = (room: RoomState, bots: ReadonlyArray<SeatId>): RoomState => ({
		...room,
		seats: Array.map(room.seats, held =>
			bots.includes(held.seat) ? { kind: "bot", seat: held.seat } : held,
		),
	})

	const actingIn = (room: RoomState) => Option.map(mainOf(room), ({ seat }) => seat)

	/** The first room of the four-seat walk waiting on `seat` for `decision`. */
	const waitingOn = (decision: "placement" | "roll" | "turn", seat: SeatId) =>
		Option.getOrThrow(
			Array.findFirst(
				states,
				room =>
					seatsOf(room).length === 4 &&
					Option.exists(mainOf(room), main => main.decision === decision && main.seat === seat),
			),
		)

	const finished = Option.getOrThrow(Array.findFirst(states, room => room.kind === "playing"))

	// The search above found a playing room.
	if (finished.kind !== "playing" || finished.game.progress.kind !== "running")
		throw new Error("Expected a running game")

	const won: RoomState = {
		...finished,
		game: {
			...finished.game,
			progress: {
				kind: "finished",
				winner: "A",
				remaining: finished.game.progress.remaining,
				turn: finished.game.progress.turn,
			},
		},
	}

	it("is the lowest one in a full lobby, and the player is marked as holding it over a bot", () => {
		const room = withBotsIn(lobby(["A", "B", "C", "D"]), ["C", "D"])
		const joined = unwrap(claim(room, "B", newcomer))

		expect([joined.seat, joined.fresh]).toEqual(["C", true])
		expect(joined.room.version).toBe(room.version + 1)
		expect(botsOf(joined.room)).toEqual(["D"])
		expect(overBotsOf(joined.room)).toEqual(["C"])
		expect(seatOf({ room: joined.room, hash: newcomer })).toEqual(Option.some("C"))

		// The last bot goes too; then every seat is a player's.
		const last = unwrap(claim(joined.room, "B", Str.padStart(64, "0")("ea")))
		expect(last.seat).toBe("D")
		expect(claim(last.room, "B", Str.padStart(64, "0")("eb"))).toEqual(
			Result.fail({ kind: "seat-taken" }),
		)
	})

	it("is the lowest one not on turn, at placement, before the roll and after it", () => {
		for (const decision of ["placement", "roll", "turn"] as const)
			for (const [acting, taken] of [
				["A", "B"],
				["B", "C"],
				["C", "B"],
				["D", "B"],
			] as const) {
				const room = withBotsIn(waitingOn(decision, acting), ["B", "C", "D"])
				const joined = unwrap(claim(room, "B", newcomer))

				expect({ decision, acting, taken: joined.seat }).toEqual({ decision, acting, taken })
				expect(overBotsOf(joined.room)).toEqual([taken])
				expect(actingIn(joined.room)).toEqual(Option.some(acting))
			}
	})

	it("comes with everything in it, and leaves the version and every other seat as they were", () => {
		for (const decision of ["placement", "roll", "turn"] as const) {
			const room = withBotsIn(waitingOn(decision, "A"), ["C"])
			const joined = unwrap(claim(room, "B", newcomer)).room

			expect(joined).toEqual({
				...room,
				seats: Array.map(room.seats, held =>
					held.seat === "C" ? { kind: "player", seat: "C", hash: newcomer, overBot: true } : held,
				),
			})

			for (const viewer of seatsOf(room))
				expect(viewFor({ room: joined, viewer })).toEqual(viewFor({ room, viewer }))

			// The bot gets the very same seat back.
			expect(unwrap(remove(joined, "C"))).toEqual(room)
		}
	})

	it("waits while the only bot is on turn, and never falls to a player's seat, present or absent", () => {
		for (const decision of ["placement", "roll", "turn"] as const) {
			const room = withBotsIn(waitingOn(decision, "B"), ["B"])

			for (const absent of [[], ["C", "D"]] as const)
				expect(claim(withAbsent({ room, absent }), "C", newcomer)).toEqual(
					Result.fail({ kind: "bot-turn" }),
				)

			const alone = withAbsent({ room: waitingOn(decision, "B"), absent: ["C"] })
			expect(claim(alone, "C", newcomer)).toEqual(Result.fail({ kind: "started" }))
		}
	})

	it("is refused once the game is won, with bots or without", () => {
		for (const room of [won, withBotsIn(won, ["B", "C"])])
			expect(claim(room, "B", newcomer)).toEqual(Result.fail({ kind: "started" }))
	})

	it("goes to a browser that holds no seat; one that does gets its own back", () => {
		const room = withBotsIn(waitingOn("roll", "A"), ["B", "C"])

		expect(claim(room, "B", newcomer, [hashOf("D")])).toEqual(
			Result.succeed({ room, seat: "D", fresh: false }),
		)
	})

	it("goes back to the bot when the host removes the player, in the lobby and in a game", () => {
		const full = withBotsIn(lobby(["A", "B", "C", "D"]), ["C"])

		for (const room of [full, withBotsIn(waitingOn("turn", "C"), ["B"])]) {
			const { room: joined, seat } = unwrap(claim(room, "B", newcomer))

			expect(remove(joined, seat, "D")).toEqual(Result.fail({ kind: "not-host" }))
			const back = unwrap(remove(joined, seat))

			expect(botsOf(back)).toEqual([seat])
			expect(overBotsOf(back)).toEqual([])
			expect(back.version).toBe(joined.version + (room.kind === "lobby" ? 1 : 0))
			expect(holds({ room: back, seat, hash: newcomer })).toBe(false)
			expect(socketFate({ room: back, seat, hash: newcomer })).toBe("removed")

			// The player may come back over the same link.
			const again = unwrap(claim(back, "B", Str.padStart(64, "0")("ea"), [newcomer]))
			expect([again.seat, again.fresh]).toEqual([seat, true])
		}

		// In the lobby the host can then take the bot out as well, which opens the seat.
		const back = unwrap(remove(unwrap(claim(full, "B", newcomer)).room, "C"))
		expect(seatsOf(unwrap(remove(back, "C")))).toEqual(["A", "B", "D"])
	})

	it("is the bot's again even while its player was absent, who is then absent no more", () => {
		const { room } = unwrap(claim(withBotsIn(waitingOn("turn", "A"), ["C"]), "B", newcomer))
		const away = withAbsent({ room, absent: ["B", "C"] })

		expect(absentOf(unwrap(remove(away, "C")))).toEqual(["B"])
	})

	it("is the only kind the host can empty in a running game, and none is once it is won", () => {
		const { room } = unwrap(claim(withBotsIn(waitingOn("roll", "A"), ["B", "C"]), "B", newcomer))

		for (const [label, target] of [
			["the host", "A"],
			["a bot", "C"],
			["an original player", "D"],
		] as const)
			expect({ label, removed: remove(room, target) }).toEqual({
				label,
				removed: Result.fail({ kind: "not-removable" }),
			})

		const over: RoomState = { ...won, seats: Array.take(room.seats, seatsOf(won).length) }
		expect(remove(over, "B")).toEqual(Result.fail({ kind: "wrong-phase" }))
	})

	it("stays marked in storage, and a record written before the mark holds no such seat", () => {
		const { room } = unwrap(claim(withBotsIn(waitingOn("turn", "A"), ["C"]), "B", newcomer))
		const written = Effect.runSync(writeStored(room))
		const read = (text: string) => Option.some(text).pipe(readStored, Effect.runSync)

		expect(read(written)).toEqual({ kind: "ready", room })
		expect(occurrencesOf(written, '"overBot":true')).toBe(1)

		const older = Str.replaceAll(/,"overBot":(true|false)/g, "")(written)
		expect(older).not.toContain("overBot")
		const loaded = read(older)
		expect(loaded.kind === "ready" ? overBotsOf(loaded.room) : ["unread"]).toEqual([])
	})
})

describe("room socket attachments", () => {
	const decode = Schema.decodeUnknownOption(SocketSeat)

	it("trusts only an attachment that carries the credential hash it was accepted with", () => {
		expect(decode({ seat: "B", hash: hashOf("B") })).toEqual(
			Option.some({ seat: "B", hash: hashOf("B") }),
		)

		// The shape trunk wrote, with no hash, and other damaged shapes do not decode, so the room
		// closes such a socket (1008, no seat) instead of sending it views or taking its actions.
		for (const attachment of [
			{ seat: "B" },
			{ seat: "B", hash: "not-a-hash" },
			{ hash: hashOf("B") },
			{ seat: "E", hash: hashOf("B") },
			"seat:B",
		])
			expect(decode(attachment)).toEqual(Option.none())
	})

	it("holds a seat only while the attachment's hash is still that seat's credential", () => {
		const room = lobby(["A", "B", "C"])
		const attachment = Option.getOrThrow(decode({ seat: "B", hash: hashOf("B") }))

		expect(holds({ room, ...attachment })).toBe(true)
		expect(holds({ room, seat: "B", hash: hashOf("C") })).toBe(false)
		expect(holds({ room: lobby(["A", "C"]), ...attachment })).toBe(false)
	})
})

/** A playing room as layouts 1 to 3 stored it: no clocks, and no `auto` flag on its last action. */
const {
	clock: _clock,
	action: _action,
	absent: _absent,
	emptySince: _emptySince,
	...layoutOneFields
} = Playing.fields

/** A playing room as layout 4 stored it: clocks with no stand-in, and no absent seats. */
const encodeLayoutFour = Schema.encodeSync(
	Schema.toCodecJson(
		Schema.Struct({ ...layoutOneFields, action: Playing.fields.action, clock: LegacyRoomClock }),
	),
)

const encodeLayoutOne = Schema.encodeSync(Schema.toCodecJson(Schema.Struct(layoutOneFields)))

const encodeLayoutTwo = Schema.encodeSync(
	Schema.toCodecJson(
		Schema.Struct({
			...layoutOneFields,
			action: Schema.Option(Schema.Struct({ seat: SeatId, kind: LastAction.fields.kind })),
		}),
	),
)

describe("room storage", () => {
	const read = (raw: Option.Option<string>) => raw.pipe(readStored, Effect.runSync)
	const reencode = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))
	const encodeRoom = Schema.encodeSync(Schema.toCodecJson(RoomStateSchema))
	const room = lobby(["A", "B"])
	const valid = Effect.runSync(writeStored(room))

	it("reads nothing as missing", () => {
		expect(read(Option.none())).toEqual({ kind: "missing" })
	})

	it("fails closed on an undecodable or unknown-version record", () => {
		const planted = [
			"{not json",
			"null",
			'"room"',
			reencode({ room: encodeRoom(room) }),
			Str.replace(`"schema":${storedRoomVersion}`, `"schema":${storedRoomVersion + 1}`)(valid),
			reencode({ schema: storedRoomVersion, room: { kind: "lobby", version: -1 } }),
		]

		for (const text of planted)
			expect(read(Option.some(text)), Str.slice(0, 40)(text)).toEqual({ kind: "unavailable" })

		expect(read(Option.some(valid)).kind).toBe("ready")
		expect(Schema.decodeSync(StoredRoom)(valid).schema).toBe(storedRoomVersion)
	})

	it("writes every record at layout 5, with a playing room's last action, clocks, and absent seats", () => {
		const parse = Schema.decodeSync(Schema.fromJsonString(Schema.Unknown))

		const live = Option.getOrThrow(
			Array.findFirst(states, state => state.kind === "playing" && Option.isSome(state.action)),
		)

		const written = Effect.runSync(writeStored(live))
		expect(parse(written)).toMatchObject({ schema: 5, room: { kind: "playing" } })
		expect(written).toContain('"action"')
		expect(written).toContain('"clock"')
		expect(written).toContain('"standIn"')
		expect(written).toContain('"absent"')
		expect(parse(valid)).toMatchObject({ schema: 5, room: { kind: "lobby" } })

		// So does a bot's seat, in the lobby and once the game starts.
		const bots = unwrap(
			step({
				room: unwrap(step({ room, seat: "A", message: { kind: "add-bot", id: 1 } })),
				seat: "A",
				message: { kind: "add-bot", id: 2 },
			}),
		)

		const started = unwrap(step({ room: bots, seat: "A", message: { kind: "start", id: 3 } }))

		for (const seated of [bots, started]) {
			const text = Effect.runSync(writeStored(seated))
			expect(text).toContain('{"kind":"bot","seat":"C"}')
			expect(read(Option.some(text))).toEqual({ kind: "ready", room: seated })
		}

		// An absent seat survives a write and a read.
		if (live.kind !== "playing") throw new Error("Expected a playing room")
		const away = { ...live, absent: ["B" as const] }
		expect(read(Option.some(Effect.runSync(writeStored(away))))).toEqual({
			kind: "ready",
			room: away,
		})
	})

	it("stores since when nobody is connected in every phase, and loads a record written before it as connected", () => {
		const ofKind = (kind: RoomState["kind"]) =>
			Option.getOrThrow(Array.findFirst(states, state => state.kind === kind))

		for (const live of [room, ofKind("placing"), ofKind("playing")]) {
			const empty = { ...live, emptySince: Option.some(42) }
			const text = Effect.runSync(writeStored(empty))
			expect(read(Option.some(text))).toEqual({ kind: "ready", room: empty })

			const older = Str.replace(/"emptySince":[^}]*},?/, "")(text)
			expect(older).not.toContain("emptySince")
			expect(read(Option.some(older))).toEqual({ kind: "ready", room: live })
		}
	})

	it("loads a record of every layout written before bots, whose seats have no kind, as players", () => {
		const encodedBoard = Board.pipe(
			Schema.toCodecJson,
			Schema.fromJsonString,
			Schema.encodeSync,
		)(board)

		const a = "000000000000000000000000000000000000000000000000000000000000000a"
		const b = "000000000000000000000000000000000000000000000000000000000000000b"

		// The seats exactly as every earlier room wrote them.
		for (const schema of [1, 2, 3, 4, 5])
			expect(
				read(
					Option.some(
						`{"schema":${schema},"room":{"kind":"lobby","version":1,"board":${encodedBoard},"seats":[{"seat":"A","hash":"${a}"},{"seat":"B","hash":"${b}"}]}}`,
					),
				),
			).toEqual({ kind: "ready", room })

		// A started room too: its record without the new field reads back to the same room.
		const live = Option.getOrThrow(Array.findLast(states, state => state.kind === "playing"))
		const written = Effect.runSync(writeStored(live))
		const old = Str.replaceAll('"kind":"player",', "")(written)
		expect(occurrencesOf(written, '"kind":"player",')).toBe(seatsOf(live).length)
		expect(read(Option.some(old))).toEqual({ kind: "ready", room: live })
	})

	it("fails closed on a record whose seats are not one player or bot each", () => {
		const seated = (seats: string) => Str.replace(/"seats":\[.*?\]/, `"seats":${seats}`)(valid)

		// The same splice with a sound roster still reads.
		expect(
			read(Option.some(seated(`[{"seat":"A","hash":"${hashOf("A")}"},{"kind":"bot","seat":"B"}]`)))
				.kind,
		).toBe("ready")

		for (const seats of [
			'[{"seat":"A"}]',
			`[{"seat":"A","hash":"${hashOf("A")}"},{"kind":"bot","seat":"A"}]`,
			'[{"kind":"robot","seat":"A"}]',
		])
			expect(read(Option.some(seated(seats)))).toEqual({
				kind: "unavailable",
			})
	})

	it("loads a layout 4 record, written before absent seats, with no seat absent and no stand-in", () => {
		const reencode = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))

		const live = Option.getOrThrow(
			Array.findFirst(states, state => state.kind === "playing" && Option.isSome(state.action)),
		)

		// A playing state was found above.
		if (live.kind !== "playing") throw new Error("Expected a playing room")
		const { standIn: _standIn, ...legacyClock } = live.clock

		const layoutFour = reencode({
			schema: 4,
			room: encodeLayoutFour({ ...live, clock: legacyClock }),
		})

		expect(layoutFour).not.toContain('"absent"')
		expect(layoutFour).not.toContain('"standIn"')

		expect(read(Option.some(layoutFour))).toEqual({
			kind: "ready",
			room: { ...live, clock: { ...live.clock, standIn: Option.none() }, absent: [] },
		})
	})

	it("loads a layout 1 record, written before the last action, with no last action", () => {
		const live = Option.getOrThrow(
			Array.findFirst(states, state => state.kind === "playing" && Option.isSome(state.action)),
		)

		// A playing state was found above.
		if (live.kind !== "playing") throw new Error("Expected a playing room")
		const layoutOne = encodeLayoutOne(live)
		expect(reencode(layoutOne)).not.toContain('"action"')
		expect(reencode(layoutOne)).not.toContain('"clock"')

		expect(read(Option.some(reencode({ schema: 1, room: layoutOne })))).toEqual({
			kind: "ready",
			room: { ...live, action: Option.none() },
		})
		expect(read(Option.some(reencode({ schema: 1, room: encodeRoom(room) })))).toEqual({
			kind: "ready",
			room,
		})
	})

	it("loads a layout 1 or 2 record holding a queued discard as one open discard window", () => {
		const shared = sharedWindow(3)
		const { opened } = shared

		// The fixture is a playing room.
		if (opened.kind !== "playing") throw new Error("Expected a playing room")
		const { game } = opened

		// The fixture opens a window that two seats owe.
		if (game.progress.kind !== "running" || game.progress.activity.kind !== "discarding")
			throw new Error("Expected a discard window")
		const [actor, ...remaining] = game.progress.activity.window.owing
		const encodeActivity = Schema.encodeSync(Schema.fromJsonString(Schema.toCodecJson(Activity)))
		const windowText = encodeActivity(game.progress.activity)

		// The same activity as layouts 1 and 2 stored it: a queue, the seat to discard now first.
		const queueText = reencode({ kind: "discarding", queue: { actor, remaining } })
		const layoutTwo = reencode({ schema: 2, room: encodeLayoutTwo(opened) })
		expect(layoutTwo).not.toContain('"auto"')
		expect(layoutTwo).not.toContain('"clock"')
		const layoutOne = reencode({ schema: 1, room: encodeLayoutOne(opened) })

		for (const text of [layoutTwo, layoutOne]) expect(occurrencesOf(text, windowText)).toBe(1)
		const legacy = Str.replace(windowText, queueText)

		expect(read(Option.some(legacy(layoutTwo)))).toEqual({ kind: "ready", room: opened })
		// Layout 3 already stores the window; it reads with idle clocks and no `auto` move.
		expect(read(Option.some(reencode({ schema: 3, room: encodeLayoutTwo(opened) })))).toEqual({
			kind: "ready",
			room: opened,
		})
		expect(read(Option.some(legacy(layoutOne)))).toEqual({
			kind: "ready",
			room: { ...opened, action: Option.none() },
		})

		// A token captured from the stored queue's view still discards after the upgrade.
		const upgraded = read(Option.some(legacy(layoutTwo)))

		// The record was read above.
		if (upgraded.kind !== "ready") throw new Error("Expected a stored room")
		const owed = Array.getUnsafe(shared.discards, 1)
		const later = step({ room: upgraded.room, seat: owed.seat, message: message(owed.attempt) })
		expect(Result.isSuccess(later)).toBe(true)
	})

	it("rebuilds a room from storage that serves a reconnecting seat its current view", () => {
		const encode = Schema.encodeSync(ServerFrame)

		for (const live of Array.filter(states, (_, index) => index % 25 === 0)) {
			const rebuilt = writeStored(live).pipe(Effect.runSync, Option.some, read)

			// A record the room wrote always reads back.
			if (rebuilt.kind !== "ready") throw new Error("Expected a stored room")

			for (const viewer of seatsOf(live)) {
				const before = viewFor({ room: live, viewer })
				const after = viewFor({ room: rebuilt.room, viewer })
				expect(rebuilt.room.version).toBe(live.version)
				expect(
					encode({
						kind: "view",
						clocks: [],
						absent: [],
						bots: [],
						overBots: [],
						version: rebuilt.room.version,
						view: after,
					}),
				).toBe(
					encode({
						kind: "view",
						clocks: [],
						absent: [],
						bots: [],
						overBots: [],
						version: live.version,
						view: before,
					}),
				)
			}
		}
	})
})
