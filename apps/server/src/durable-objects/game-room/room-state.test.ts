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
import {
	standardColors,
	type ClientMessage,
	LastAction,
	RoomCode,
	ServerFrame,
	ServerMessage,
	type RoomSettings,
	standardSettings,
} from "@settle/protocol"
import { Array, Effect, Layer, Option, pipe, Record, Result, Schema, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { purchaseGame } from "../../../../web/test/fixtures/game-fixture"
import { victoryGame } from "../../../../web/test/fixtures/victory-fixture"
import { guest, type Sender } from "../../auth/profile"
import { absentOf, botsOf, idleClock, LegacyRoomClock } from "./clock"
import {
	claimSeat,
	followSeat,
	probeSeat,
	heldSeat,
	holds,
	createRoom,
	drawColors,
	handoverOf,
	profilesOf,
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
	const room = createRoom({
		board,
		colors: standardColors,
		settings: standardSettings,
		hash: hashOf("A"),
		sender: guest,
	})

	return room.kind !== "lobby"
		? room
		: {
				...room,
				version: seats.length - 1,
				seats: Array.map(seats, seat => ({
					kind: "player",
					seat,
					hash: hashOf(seat),
					blocked: [],
					...guest,
				})),
			}
}

/** `seat` names the seat the request asks for; the room assigns the lowest free one. */
const claim = (room: RoomState, _seat: SeatId, hash: string, held: ReadonlyArray<string> = []) =>
	claimSeat({ room, hash, held, sender: guest })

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
		const stage = viewFor({ room, viewer: seat })

		if (stage.kind === "setup") {
			const { progress } = stage.view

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

		if (stage.kind !== "playing") return []
		const { turn, own } = stage.view

		const attempts: TurnAttempt[] = (() => {
			switch (turn.kind) {
				case "awaiting-roll":
					return [turn.roll, ...turn.plays]
				case "actions":
					return [
						...turn.builds,
						...turn.maritime.slice(0, 4),
						turn.endTurn,
						...Option.toArray(turn.buy),
						...turn.plays,
						...Option.match(turn.proposal, {
							onNone: () => [],
							onSome: expected =>
								Array.map(
									Array.filter(Resource.literals, resource => own.hand[resource] > 0).slice(0, 1),
									give => ({
										kind: "propose-trade" as const,
										expected,
										terms: { give: one(give), receive: one(give === "ore" ? "grain" : "ore") },
									}),
								),
						}),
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
					return turn.current.kind === "pending"
						? [...Option.toArray(turn.accept), turn.decline]
						: []
				case "offering":
					return [...turn.confirmations, turn.close]
				default:
					return []
			}
		})()

		return Array.map(attempts, attempt => ({ seat, attempt }))
	})

const kindOf = (attempt: SetupAttempt | TurnAttempt) =>
	"placement" in attempt ? `place-${attempt.placement.kind}` : attempt.kind

type TakenOffer = Offer & { readonly kind: string }

/**
 * A deterministic walk through lobby, placement, and play, applying offered
 * attempts. It records which kinds were attempted and accepted, so a kind the
 * room always rejects fails the suite instead of being skipped.
 */
const walk = (seed: number, seatCount: 3 | 4, steps: number) => {
	const next = random(seed)
	const layer = entropy(seed)
	const seats = (["A", "B", "C", "D"] as const).slice(0, seatCount)

	let room = unwrap(
		step({
			room: lobby(seats),
			seat: "A",
			message: { kind: "start", id: 0, settings: Option.none() },
		}),
	)

	const states = [room]
	/** The seat, kind, and attempt that produced each state after the first. */
	const taken: Array<TakenOffer> = []
	const attempted = new Set<string>()
	const accepted = new Set<string>()
	const draws = new Set<string>()
	let offeredThisTurn = false

	for (let count = 0; count < steps; count++) {
		const raw = offered(room)

		const options = offeredThisTurn
			? Array.filter(
					raw,
					({ attempt }) => "placement" in attempt || attempt.kind !== "propose-trade",
				)
			: raw

		if (options.length === 0) break
		// Uniform play almost never holds wool, grain, and ore together, so the walk
		// buys whenever it can and sometimes trades with the bank toward a purchase.
		const buy = Array.findFirst(options, option => kindOf(option.attempt) === "buy-development")

		const toward = Array.findFirst(
			options,
			({ attempt }) =>
				!("placement" in attempt) &&
				attempt.kind === "maritime" &&
				attempt.terms.receive.wool + attempt.terms.receive.grain + attempt.terms.receive.ore > 0,
		)

		const choice = Option.isSome(buy)
			? buy.value
			: Option.isSome(toward) && next(3) === 0
				? toward.value
				: // The option list is nonempty.
					Option.getOrThrow(Array.get(options, next(options.length)))

		const kind = kindOf(choice.attempt)
		attempted.add(kind)
		const result = step({ room, seat: choice.seat, message: message(choice.attempt) })

		if (Result.isFailure(result)) continue
		accepted.add(kind)

		if (kind === "propose-trade") offeredThisTurn = true

		if (kind === "roll") offeredThisTurn = false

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

type ListedSeat = {
	readonly id: SeatId
	readonly handCount: number
}

/** What an attempt gives the bank and takes from it in front of the whole table. */
const openly = (attempt: SetupAttempt | TurnAttempt) => {
	if (!("kind" in attempt)) return Option.none()

	switch (attempt.kind) {
		case "maritime":
			return Option.some(attempt.terms)
		case "play-year-of-plenty":
			return Option.some({ give: zero, receive: attempt.cards })
		case "discard":
			return Option.some({ give: attempt.cards, receive: zero })
		default:
			return Option.none()
	}
}

/** What a roll says the bank paid all seats together. */
const paidBy = (before: RoomState, after: RoomState) => {
	// Only a playing room rolls.
	if (before.kind !== "playing" || after.kind !== "playing") throw new Error("Expected play")

	const held = (game: Game, resource: Resource) =>
		Array.reduce(game.seats, 0, (sum, seat) => sum + seat.hand[resource])

	return Option.some({
		give: zero,
		receive: Record.map(
			zero,
			(_, resource) => held(after.game, resource) - held(before.game, resource),
		),
	})
}

describe("room view values", () => {
	const encodeFrame = Schema.encodeSync(ServerFrame)
	const decodeFrame = Schema.decodeSync(ServerFrame)
	const handEqual = Schema.toEquivalence(CardVector)

	it("sends every seat the same last action: only who acted, the public kind of action, whether the room made it, a trade's partner, the resource a Monopoly names, and what a move openly gave the bank or took from it", () => {
		const seen = new Set<string>()

		for (const { states: walked, taken } of walks)
			for (const [index, room] of walked.entries()) {
				const snapshots = Array.map(seatsOf(room), viewer =>
					decodeFrame(
						encodeFrame({
							kind: "snapshot",
							clocks: [],
							absent: [],
							bots: [],
							profiles: [],
							colors: standardColors,
							settings: standardSettings,
							blocked: [],
							version: room.version,
							stage: viewFor({ room, viewer }),
						}),
					),
				)

				for (const snapshot of snapshots) {
					if (snapshot.kind !== "snapshot" || snapshot.stage.kind !== "playing") continue
					const cause = Array.get(taken, index - 1)
					const placed = Option.exists(cause, ({ kind }) => Str.startsWith("place-")(kind))

					expect(snapshot.stage.action).toEqual(
						placed
							? Option.none()
							: Option.map(cause, ({ seat, kind, attempt }) => ({
									seat,
									kind,
									auto: false,
									partner: "partner" in attempt ? Option.some(attempt.partner) : Option.none(),
									resource: "resource" in attempt ? Option.some(attempt.resource) : Option.none(),
									exchange:
										kind === "roll"
											? paidBy(Array.getUnsafe(walked, index - 1), room)
											: openly(attempt),
								})),
					)

					// The field holds the actor, kind, flag, partner, named resource and open exchange alone: no hand, and no card a seat may not know.
					expect(Option.map(snapshot.stage.action, Record.keys)).toEqual(
						Option.map(snapshot.stage.action, () => [
							"seat",
							"kind",
							"auto",
							"partner",
							"resource",
							"exchange",
						]),
					)
					Option.map(snapshot.stage.action, ({ kind }) => seen.add(kind))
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
						kind: "snapshot",
						clocks: [],
						absent: [],
						bots: [],
						profiles: [],
						colors: standardColors,
						settings: standardSettings,
						blocked: [],
						version: room.version,
						stage: viewFor({ room, viewer }),
					}),
				)

				// Every frame built here is a snapshot.
				if (received.kind !== "snapshot") throw new Error("Expected a snapshot frame")
				const { stage } = received

				if (stage.kind === "lobby") continue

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
				expect(stage.view.own.hand).toEqual(own.hand)
				compared++

				if (stage.kind === "playing") {
					expect(stage.view.own.development.ready).toEqual(own.ready)
					expect(stage.view.own.development.new).toEqual(own.fresh)

					if (own.ready.length + own.fresh.length > 0) held++
				}

				for (const other of truth) {
					const count = Array.reduce(Resource.literals, 0, (sum, r) => sum + other.hand[r])

					const listedSeats: ReadonlyArray<ListedSeat> = stage.view.seats

					const listed = Option.getOrThrow(
						Array.findFirst(listedSeats, seat => seat.id === other.id),
					)

					expect(listed.handCount).toBe(count)

					if (other.id === viewer || handEqual(other.hand, own.hand)) continue
					differing++
					// Where hands differ, the frame matches only the viewer's own hand.
					expect(handEqual(stage.view.own.hand, other.hand)).toBe(false)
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
				kind: "snapshot",
				clocks: [],
				absent: [],
				bots: [],
				profiles: [],
				colors: standardColors,
				settings: standardSettings,
				blocked: [],
				version: room.version,
				stage: view,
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
					Option.some({
						seat: second.seat,
						kind: "discard",
						auto: false,
						partner: Option.none(),
						resource: Option.none(),
						exchange: openly(second.attempt),
					}),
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

				// Open-table responses use `openedRevision` and may be revised while the offer stays open.
				if (
					!("placement" in attempt) &&
					attempt.kind === "respond-trade" &&
					following.kind === "playing" &&
					following.game.progress.kind === "running" &&
					following.game.progress.activity.kind === "ready" &&
					Option.isSome(following.game.progress.activity.offer)
				)
					continue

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
		// Replays of placements and turn attempts fail on their captured tokens. The shared discard
		// window's own test replays a discard while another seat still owes one.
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
				const stage = viewFor({ room, viewer })
				expect(stage.viewer).toBe(viewer)

				if (stage.kind !== "lobby") expect(stage.view.own.id).toBe(viewer)
				expect(() =>
					encode({
						kind: "snapshot",
						clocks: [],
						absent: [],
						bots: [],
						profiles: [],
						colors: standardColors,
						settings: standardSettings,
						blocked: [],
						version: room.version,
						stage,
					}),
				).not.toThrow()
			}
	})
})

describe("room lobby", () => {
	it("assigns the lowest free seat whatever seat a claim names, so no gap can form", () => {
		const host = createRoom({
			board,
			colors: standardColors,
			settings: standardSettings,
			hash: hashOf("A"),
			sender: guest,
		})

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
			Result.isSuccess(
				step({
					room: assigned.room,
					seat: "A",
					message: { kind: "start", id: 1, settings: Option.none() },
				}),
			),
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
		const room = createRoom({
			board,
			colors: standardColors,
			settings: standardSettings,
			hash: hashOf("A"),
			sender: guest,
		})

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
			Result.isSuccess(
				step({
					room: others,
					seat: "A",
					message: { kind: "start", id: 2, settings: Option.none() },
				}),
			),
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
			step({
				room: lobby(["A", "B", "C"]),
				seat: "A",
				message: { kind: "start", id: 4, settings: Option.none() },
			}),
		)

		expect(claim(started, "D", hashOf("D"), [hashOf("A"), hashOf("C")])).toEqual(ambiguous)
	})

	it("returns a held seat after the game starts", () => {
		const started = unwrap(
			step({
				room: lobby(["A", "B", "C"]),
				seat: "A",
				message: { kind: "start", id: 3, settings: Option.none() },
			}),
		)

		expect(claim(started, "D", hashOf("D"), [hashOf("B")])).toEqual(
			Result.succeed({ room: started, seat: "B", fresh: false }),
		)
		expect(claim(started, "D", hashOf("D"))).toEqual(Result.fail({ kind: "started" }))
	})

	it("starts only with three or four claimed seats, by the host", () => {
		const start = { kind: "start", id: 1, settings: Option.none() } as const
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

	it("starts only by the settings the host's page showed", () => {
		const settings = { ...standardSettings, pointsToWin: 5 }

		const configured = unwrap(
			step({
				room: lobby(["A", "B", "C"]),
				seat: "A",
				message: { kind: "configure", id: 1, settings },
			}),
		)

		const start = (seen: Option.Option<RoomSettings>) =>
			step({ room: configured, seat: "A", message: { kind: "start", id: 2, settings: seen } })

		// A page that has yet to see the change, such as one that just reconnected.
		expect(start(Option.some(standardSettings))).toEqual(Result.fail({ kind: "settings-changed" }))
		expect(unwrap(start(Option.some(settings)))).toMatchObject({ kind: "placing", settings })
		// A page from before there were settings names none.
		expect(unwrap(start(Option.none()))).toMatchObject({ kind: "placing", settings })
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

describe("seat colors", () => {
	const drawn = (draws: ReadonlyArray<number>) => {
		const left = [...draws]

		return Effect.runSync(
			drawColors().pipe(
				Effect.provideService(Entropy, { below: () => Effect.sync(() => left.shift() ?? 0) }),
			),
		)
	}

	it("deals each color once, and the host's from all four", () => {
		expect(drawn([0, 0, 0, 0])).toEqual(standardColors)
		expect(drawn([3, 1, 1, 0])).toEqual({ A: "white", B: "blue", C: "orange", D: "red" })
		expect(Array.map([0, 1, 2, 3], first => drawn([first]).A)).toEqual([
			"red",
			"blue",
			"orange",
			"white",
		])
	})

	it("keeps them from the lobby through placement, and reads a room stored before they were drawn", () => {
		const colors = drawn([2, 2, 0, 0])
		const room = { ...lobby(["A", "B", "C"]), colors }
		const start = { kind: "start", id: 2, settings: Option.none() } as const
		expect(unwrap(step({ room, seat: "A", message: start })).colors).toEqual(colors)

		const text = Effect.runSync(writeStored(room))
		const older = Str.replace(/"colors":\{[^}]*\},?/, "")(text)
		expect(older).not.toBe(text)
		expect(Effect.runSync(readStored(Option.some(older)))).toMatchObject({
			kind: "ready",
			room: { colors: standardColors },
		})
	})
})

describe("room seat removal", () => {
	const remove = (room: RoomState, seat: SeatId, target: SeatId) =>
		step({ room, seat, message: { kind: "remove", id: 1, seat: target } })

	const start = (room: RoomState) =>
		step({ room, seat: "A", message: { kind: "start", id: 2, settings: Option.none() } })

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
		["no one removes during placement", placing, "A", "B", Result.fail("wrong-phase")],
		["no one removes during play", playing, "A", "B", Result.fail("wrong-phase")],
		["a guest during play is told the phase first", playing, "B", "C", Result.fail("wrong-phase")],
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

	it("rejects a removal once the game has started, and keeps the started roster", () => {
		const started = unwrap(start(lobby(["A", "B", "C"])))
		expect(remove(started, "A", "B")).toEqual(Result.fail({ kind: "wrong-phase" }))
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

	const start = (room: RoomState) =>
		step({ room, seat: "A", message: { kind: "start", id: 3, settings: Option.none() } })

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

	it("refuses to remove a bot or a player once the game has started, while placing and in play", () => {
		const placing = unwrap(start(withBots(["A", "B"], 1)))
		// Every walk passes through play.
		const played = Option.getOrThrow(Array.findLast(states, ({ kind }) => kind === "playing"))
		const playing: RoomState = { ...played, seats: placing.seats }

		for (const room of [placing, playing])
			for (const target of ["B", "C"] as const)
				expect(remove(room, target)).toEqual(Result.fail({ kind: "wrong-phase" }))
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

	it("seats joiners around the bots, refuses them at a full table, and never hands out a bot's seat", () => {
		const room = withBots(["A"], 2)
		const joined = unwrap(claim(room, "B", newcomer))
		expect(joined.seat).toBe("D")
		expect(claim(joined.room, "B", Str.padStart(64, "0")("ea"))).toEqual(
			Result.fail({ kind: "seat-taken" }),
		)
		expect(claim(withBots(["A"], 3), "B", newcomer)).toEqual(Result.fail({ kind: "seat-taken" }))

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
		expect(claim(unwrap(start(room)), "B", newcomer)).toEqual(Result.fail({ kind: "started" }))
	})
})

describe("room settings", () => {
	const chosen: RoomSettings = {
		pointsToWin: 12,
		cardLimit: 9,
		friendlyRobber: true,
		bankHidden: true,
		turnSeconds: 90,
	}

	const configure = (room: RoomState, seat: SeatId = "A") =>
		step({ room, seat, message: { kind: "configure", id: 1, settings: chosen } })

	const start = (room: RoomState) =>
		step({ room, seat: "A", message: { kind: "start", id: 2, settings: Option.none() } })

	it("starts with the usual ones, and takes the host's as the next version", () => {
		const room = lobby(["A", "B", "C"])
		expect(room.settings).toEqual(standardSettings)

		const configured = unwrap(configure(room))
		expect(configured).toEqual({ ...room, version: room.version + 1, settings: chosen })
	})

	it("refuses a guest's, and any once the game has started", () => {
		const room = lobby(["A", "B", "C"])
		expect(configure(room, "B")).toEqual(Result.fail({ kind: "not-host" }))

		const started = unwrap(start(room))
		expect(configure(started)).toEqual(Result.fail({ kind: "wrong-phase" }))
		expect(configure(started, "B")).toEqual(Result.fail({ kind: "wrong-phase" }))
	})

	it("plays the game by them, and hides the bank from every seat's view", () => {
		const configured = unwrap(configure(lobby(["A", "B", "C"])))
		const placing = unwrap(start(configured))

		// The start above leads to placement.
		if (placing.kind !== "placing") throw new Error("Expected placement")
		const { turnSeconds: _turnSeconds, ...rules } = chosen
		expect(placing.settings).toEqual(chosen)
		expect(placing.setup.rules).toEqual(rules)

		for (const viewer of ["A", "B", "C"] as const)
			expect(viewFor({ room: placing, viewer })).toMatchObject({ view: { bank: Option.none() } })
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

		const started = unwrap(
			step({ room: bots, seat: "A", message: { kind: "start", id: 3, settings: Option.none() } }),
		)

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
			expect(Effect.runSync(readStored(Option.some(older)))).toEqual({ kind: "ready", room: live })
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
		const seated = (seats: string) => Str.replace(/"seats":\[.*\]/, `"seats":${seats}`)(valid)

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

	it("loads a record written before hosts chose settings with the usual ones", () => {
		const paid = Option.getOrThrow(
			Array.findFirst(
				states,
				state =>
					state.kind === "playing" && Option.exists(state.action, ({ kind }) => kind === "roll"),
			),
		)

		// A playing state was found above.
		if (paid.kind !== "playing") throw new Error("Expected a playing room")

		for (const [stored, loaded] of [
			[room, room],
			...Array.map(["placing", "playing"] as const, kind => {
				const first = Option.getOrThrow(Array.findFirst(states, state => state.kind === kind))

				return [first, first] as const
			}),
			// Its last action did not yet say what the bank paid.
			[
				paid,
				{
					...paid,
					action: Option.map(paid.action, action => ({ ...action, exchange: Option.none() })),
				},
			],
		] as const) {
			const written = Effect.runSync(writeStored(stored))

			const older = pipe(
				written,
				Str.replaceAll(/,?"exchange":\{"give":\{[^{}]*\},"receive":\{[^{}]*\}\}/g, ""),
				Str.replaceAll(/,?"(?:settings|rules)":\{[^{}]*\}/g, ""),
			)

			expect(written).toContain('"settings"')
			expect(Str.includes('"exchange"')(written)).toBe(stored === paid)
			expect(older).not.toMatch(/"settings"|"rules"|"exchange"/)
			expect(read(Option.some(older))).toEqual({ kind: "ready", room: loaded })
		}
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

		// Those layouts did not say what a roll paid.
		const loaded = {
			...opened,
			action: Option.map(opened.action, action => ({ ...action, exchange: Option.none() })),
		}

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

		expect(read(Option.some(legacy(layoutTwo)))).toEqual({ kind: "ready", room: loaded })
		// Layout 3 already stores the window; it reads with idle clocks and no `auto` move.
		expect(read(Option.some(reencode({ schema: 3, room: encodeLayoutTwo(opened) })))).toEqual({
			kind: "ready",
			room: loaded,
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
						kind: "snapshot",
						clocks: [],
						absent: [],
						bots: [],
						profiles: [],
						colors: standardColors,
						settings: standardSettings,
						blocked: [],
						version: rebuilt.room.version,
						stage: after,
					}),
				).toBe(
					encode({
						kind: "snapshot",
						clocks: [],
						absent: [],
						bots: [],
						profiles: [],
						colors: standardColors,
						settings: standardSettings,
						blocked: [],
						version: live.version,
						stage: before,
					}),
				)
			}
		}
	})
})

describe("one seat for each account", () => {
	const ada: Sender = {
		account: Option.some("ada"),
		profile: Option.some({ name: "Ada", avatar: Option.none() }),
	}

	const join = (room: RoomState, hash: string, sender: Sender, held: ReadonlyArray<string> = []) =>
		claimSeat({ room, hash, held, sender })

	const joined = unwrap(join(lobby(["A"]), hashOf("B"), ada)).room

	it("gives the account its own seat back from another browser, which alone holds it then", () => {
		const { room, seat, fresh } = unwrap(join(joined, hashOf("C"), ada))

		expect([seat, fresh]).toEqual(["B", true])
		expect(seatsOf(room)).toEqual(["A", "B"])
		expect(room.version).toBe(joined.version)
		expect(holds({ room, seat: "B", hash: hashOf("C") })).toBe(true)
		expect(holds({ room, seat: "B", hash: hashOf("B") })).toBe(false)
	})

	it("does so in a running game, which is closed to everyone else", () => {
		const three = unwrap(join(joined, hashOf("C"), guest)).room

		const running = unwrap(
			step({ room: three, seat: "A", message: { kind: "start", id: 1, settings: Option.none() } }),
		)

		expect(unwrap(join(running, hashOf("D"), ada)).seat).toBe("B")
		expect(join(running, hashOf("D"), guest)).toEqual(Result.fail({ kind: "started" }))

		expect(join(running, hashOf("D"), { ...ada, account: Option.some("grace") })).toEqual(
			Result.fail({ kind: "started" }),
		)
	})

	it("leaves guests and other accounts their own seats", () => {
		const other = unwrap(join(joined, hashOf("C"), { ...ada, account: Option.some("grace") })).room

		expect(seatsOf(unwrap(join(other, hashOf("D"), guest)).room)).toEqual(["A", "B", "C", "D"])
	})

	it("reads a room stored before seats knew their accounts", () => {
		const room = lobby(["A", "B"])
		const written = Effect.runSync(writeStored(room))
		const older = Str.replaceAll(/,"account":\{[^{}]*\}/g, "")(written)

		expect(written).toContain('"account"')
		expect(older).not.toContain('"account"')
		expect(Effect.runSync(readStored(Option.some(older)))).toEqual({ kind: "ready", room })
	})

	it("answers a probe without seating anyone", () => {
		const ask = (room: RoomState, sender: Sender, held: ReadonlyArray<string> = []) =>
			probeSeat({ room, held, sender })

		expect(unwrap(ask(joined, ada, [hashOf("B")]))).toEqual({
			room: joined,
			seat: "B",
			fresh: false,
		})

		expect(ask(joined, ada)).toEqual(Result.fail({ kind: "moved" }))
		expect(ask(joined, guest)).toEqual(Result.fail({ kind: "no-seat" }))
	})
})

describe("a seat taken on to the next game", () => {
	const ada: Sender = {
		account: Option.some("ada"),
		profile: Option.some({ name: "Ada", avatar: Option.none() }),
	}

	const follow = (room: RoomState, hash: string, sender: Sender) =>
		followSeat({ room, hash, sender })

	it("is the lowest free one, and stays the same when asked for again", () => {
		const { room, seat, fresh } = unwrap(follow(lobby(["A"]), hashOf("B"), ada))

		expect([seat, fresh]).toEqual(["B", true])
		expect(unwrap(follow(room, hashOf("B"), ada))).toEqual({ room, seat: "B", fresh: false })
	})

	it("is never taken from another browser of the same account", () => {
		const { room } = unwrap(follow(lobby(["A"]), hashOf("B"), ada))

		expect(follow(room, hashOf("C"), ada)).toEqual(Result.fail({ kind: "moved" }))
	})
})

describe("a guest's name", () => {
	const seated = (name: string, account = Option.none<string>()) => ({
		account,
		profile: Option.some({ name, avatar: Option.none() }),
	})

	const hashes = Array.map(["a", "b", "c", "d"], Str.repeat(64))

	const roomOf = (...senders: ReadonlyArray<ReturnType<typeof seated>>) =>
		Array.reduce(
			Array.drop(senders, 1),
			createRoom({
				board,
				colors: standardColors,
				settings: standardSettings,
				hash: hashes[0]!,
				sender: senders[0]!,
			}),
			(room, sender, index) =>
				unwrap(claimSeat({ room, hash: hashes[index + 1]!, held: [], sender })).room,
		)

	const named = (room: RoomState) => Array.map(profilesOf(room), ({ name }) => name)

	const rename = (room: RoomState, seat: SeatId, name: string) =>
		step({ room, seat, message: { kind: "rename", id: 1, name } })

	it("gets another number where someone has the same name and number", () => {
		expect(named(roomOf(seated("Bob#0007"), seated("bob#0007"), seated("Ada#0007")))).toEqual([
			"Bob#0007",
			"bob#0008",
			"Ada#0007",
		])
	})

	it("changes in the lobby as the next version, and keeps its number", () => {
		const room = roomOf(seated("Bob#0007"), seated("Ada#1234"))
		const renamed = unwrap(rename(room, "B", "Zoë"))

		expect(named(renamed)).toEqual(["Bob#0007", "Zoë#1234"])
		expect(renamed.version).toBe(room.version + 1)
		expect(
			named(unwrap(rename(roomOf(seated("Bob#0007"), seated("Ada#0007")), "B", "Bob"))),
		).toEqual(["Bob#0007", "Bob#0008"])
		// Their own name in other letters is no clash.
		expect(named(unwrap(rename(room, "A", "BOB")))).toEqual(["BOB#0007", "Ada#1234"])
	})

	it("does not change for an account, a bot's seat, or a running game", () => {
		const room = roomOf(seated("Bob#0007"), seated("Ada", Option.some("account-ada")))
		const full = unwrap(step({ room, seat: "A", message: { kind: "add-bot", id: 1 } }))

		expect(rename(full, "B", "Zoë")).toEqual(Result.fail({ kind: "not-guest" }))
		expect(rename(full, "C", "Zoë")).toEqual(Result.fail({ kind: "not-guest" }))

		const started = unwrap(
			step({ room: full, seat: "A", message: { kind: "start", id: 2, settings: Option.none() } }),
		)

		expect(rename(started, "A", "Zoë")).toEqual(Result.fail({ kind: "wrong-phase" }))
	})
})

describe("the way to the next game", () => {
	const other = RoomCode.make("abcdefghijklmnopqrstuvwxyz")

	const ask = (room: RoomState, seat: SeatId) => handoverOf({ room, held: [hashOf(seat)] })

	const finished = (next: Option.Option<RoomCode>): RoomState => {
		const game = victoryGame()

		return {
			kind: "playing",
			version: 40,
			emptySince: Option.none(),
			settings: { ...standardSettings, friendlyRobber: true },
			colors: standardColors,
			seats: lobby(["A", "B", "C"]).seats,
			game,
			action: Option.none(),
			clock: idleClock,
			absent: [],
			next,
		}
	}

	it("is the host's to open, and everyone's once it is open", () => {
		expect(ask(finished(Option.none()), "B")).toEqual(Result.fail({ kind: "no-room" }))
		expect(ask(finished(Option.none()), "D")).toEqual(Result.fail({ kind: "no-seat" }))
		expect(unwrap(ask(finished(Option.none()), "A"))).toMatchObject({
			seat: "A",
			settings: { friendlyRobber: true },
			next: Option.none(),
		})
		expect(unwrap(ask(finished(Option.some(other)), "B"))).toMatchObject({
			seat: "B",
			hash: hashOf("B"),
			next: Option.some(other),
		})
	})

	it("is closed until the game is over", () => {
		const room = finished(Option.none())

		if (room.kind !== "playing") return expect.unreachable("The game is not being played")

		expect(ask({ ...room, game: purchaseGame() }, "A")).toEqual(Result.fail({ kind: "no-room" }))
		expect(ask(lobby(["A", "B", "C"]), "A")).toEqual(Result.fail({ kind: "no-room" }))
	})

	it("is kept with the room, and is none in a room stored before there was one", () =>
		Effect.gen(function* () {
			const room = finished(Option.some(other))
			const text = yield* writeStored(room)
			const read = yield* readStored(Option.some(text))
			const old = Str.replace(/,"next":\{[^}]*\}/, "")(text)
			const readOld = yield* readStored(Option.some(old))

			expect(read).toEqual({ kind: "ready", room })
			expect(old).not.toBe(text)
			expect(readOld).toEqual({ kind: "ready", room: finished(Option.none()) })
		}).pipe(Effect.runPromise))
})
