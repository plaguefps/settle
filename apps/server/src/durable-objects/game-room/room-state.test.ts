import { projectDraw, type SeatId, type SetupAttempt, type TurnAttempt } from "@settle/game-engine"
import { createBaseBoard, Resource } from "@settle/game-model"
import { type ClientMessage, ServerMessage } from "@settle/protocol"
import { Array, Effect, Layer, Option, Result, Schema, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import {
	claimSeat,
	createRoom,
	Entropy,
	type RoomState,
	RoomState as RoomStateSchema,
	seatOf,
	settle,
	step,
	StoredRoom,
	viewFor,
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

const lobby = (seats: readonly SeatId[]) =>
	Array.reduce(
		Array.filter(seats, seat => seat !== "A"),
		createRoom({ board, hash: hashOf("A") }),
		(room, seat) => unwrap(claimSeat({ room, seat, hash: hashOf(seat) })),
	)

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

/** A deterministic walk through lobby, placement, and play, applying offered attempts. */
const walk = (seed: number, seatCount: 3 | 4, steps: number) => {
	const next = random(seed)
	const layer = entropy(seed)
	const seats = (["A", "B", "C", "D"] as const).slice(0, seatCount)
	let room = unwrap(step({ room: lobby(seats), seat: "A", message: { kind: "start", id: 0 } }))
	const states = [room]

	for (let count = 0; count < steps; count++) {
		const options = offered(room)

		if (options.length === 0) break
		// The option list is nonempty.
		const choice = Option.getOrThrow(Array.get(options, next(options.length)))
		const result = step({ room, seat: choice.seat, message: message(choice.attempt) })

		if (Result.isFailure(result)) continue
		room = Effect.runSync(settle(result.success).pipe(Effect.provide(layer)))
		states.push(room)
	}

	return states
}

const states = [...walk(5, 3, 500), ...walk(6, 4, 500)]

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
				const before = Schema.encodeSync(StoredRoom)(following)
				const again = step({ room: following, seat, message: message(attempt) })
				expect(Result.isFailure(again)).toBe(true)
				expect(Schema.encodeSync(StoredRoom)(following)).toBe(before)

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
	it("lets each seat be claimed once", () => {
		const room = lobby(["A", "B"])
		expect(claimSeat({ room, seat: "B", hash: hashOf("C") })).toEqual(
			Result.fail({ kind: "seat-taken" }),
		)
		expect(claimSeat({ room, seat: "A", hash: hashOf("D") })).toEqual(
			Result.fail({ kind: "seat-taken" }),
		)
		expect(claimSeat({ room, seat: "C", hash: hashOf("B") })).toEqual(
			Result.fail({ kind: "seat-taken" }),
		)
		const claimed = unwrap(claimSeat({ room, seat: "C", hash: hashOf("C") }))
		expect(claimed.version).toBe(room.version + 1)
		expect(seatOf({ room: claimed, hash: hashOf("C") })).toEqual(Option.some("C"))
		expect(seatOf({ room: claimed, hash: hashOf("D") })).toEqual(Option.none())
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
			expect(claimSeat({ room, seat: "D", hash: hashOf("D") })).toEqual(
				Result.fail({ kind: "started" }),
			)
		}
	})

	it("decodes a persisted state back to an equal state", () => {
		const encode = Schema.encodeSync(StoredRoom)
		const decode = Schema.decodeUnknownSync(StoredRoom)

		for (const kind of ["placing", "playing"] as const) {
			// Both walks pass through placement into play.
			const room = Option.getOrThrow(Array.findLast(states, candidate => candidate.kind === kind))
			const stored = encode(room)
			expect(roomEqual(decode(stored), room)).toBe(true)
		}

		expect(roomEqual(decode(encode(lobby(["A", "B"]))), lobby(["A", "B"]))).toBe(true)
	})
})
