import { projectDraw, type SeatId, type SetupAttempt } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { standardColors, standardSettings, type ClientMessage } from "@settle/protocol"
import { Array, Effect, Layer, Option, Result, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { guest } from "../../../test/guest"
import { claimSeat, createRoom, Entropy, type RoomState, settle, step, viewFor } from "./room-state"

/**
 * One room event as `GameRoom.webSocketMessage` runs it: the pure step, then
 * `settle`, before anything is saved. These cases pin the event boundaries the
 * session formal model describes (verify-session-formal).
 */
const board = await Effect.runPromise(createBaseBoard({ seed: 31 }))

const hashOf = (seat: SeatId) => Str.padStart(64, "0")(Str.toLowerCase(seat))

/** Every draw takes index 0: an identity-order deck and a roll of 1 + 1, never a seven. */
const lowest = Layer.succeed(Entropy, { below: () => Effect.succeed(0) })

const unwrap = <A, E>(result: Result.Result<A, E>): A => {
	// A rejected fixture step must fail the suite.
	if (Result.isFailure(result)) throw new Error("Rejected fixture step", { cause: result.failure })

	return result.success
}

const event = (room: RoomState, seat: SeatId, message: ClientMessage) => {
	const stepped = unwrap(step({ room, seat, message }))

	return { stepped, stored: Effect.runSync(settle(stepped).pipe(Effect.provide(lowest))) }
}

const started = (seats: ReadonlyArray<SeatId>) => {
	const lobby = Array.reduce(
		seats.slice(1),
		createRoom({
			board,
			colors: standardColors,
			settings: standardSettings,
			hash: hashOf("A"),
			sender: guest,
		}),
		(room, seat) => unwrap(claimSeat({ room, hash: hashOf(seat), held: [], sender: guest })).room,
	)

	return event(lobby, "A", { kind: "start", id: 0, settings: standardSettings }).stored
}

/** The first legal placement offered to whichever seat must place, as its own view shows it. */
const nextPlacement = (room: RoomState): Option.Option<SetupAttempt> =>
	Array.findFirst(
		Array.map(room.seats, ({ seat }) => viewFor({ room, viewer: seat })),
		stage => {
			if (stage.kind !== "setup") return Option.none()
			const { progress } = stage.view
			const seat = stage.viewer

			if (progress.kind === "settlement")
				return Option.map(Array.head(progress.legalVertices), vertex => ({
					expected: progress.expected,
					seat,
					placement: { kind: "settlement" as const, vertex },
				}))

			if (progress.kind === "road")
				return Option.map(Array.head(progress.legalEdges), edge => ({
					expected: progress.expected,
					seat,
					placement: { kind: "road" as const, edge },
				}))

			return Option.none()
		},
	)

/** Places every initial piece, one stored event per placement. */
const placeAll = (start: RoomState) => {
	const stored: RoomState[] = []
	let room = start
	let last = Option.none<RoomState>()

	for (;;) {
		const attempt = nextPlacement(room)

		if (Option.isNone(attempt)) return { stored, last }

		const result = event(room, attempt.value.seat, {
			kind: "submit",
			id: 1,
			attempt: attempt.value,
		})

		last = Option.some(result.stepped)
		stored.push(result.stored)
		room = result.stored
	}
}

describe("room event boundaries", () => {
	for (const seats of [
		["A", "B", "C"],
		["A", "B", "C", "D"],
	] as const)
		it(`stores the final placement as a started game with its deck shuffled, one version later (${seats.length} seats)`, () => {
			const placing = started(seats)
			expect(placing.kind).toBe("placing")

			const { stored, last } = placeAll(placing)

			// Four pieces per seat; every stored record before the last is still placing.
			expect(stored).toHaveLength(4 * seats.length)
			expect(Array.every(stored.slice(0, -1), room => room.kind === "placing")).toBe(true)

			const final = Option.getOrThrow(Array.last(stored))
			expect(final.kind).toBe("playing")
			expect(final.version).toBe(placing.version + 4 * seats.length)
			expect("setup" in final).toBe(false)

			// The step itself returns a game that waits on its deck; `settle` shuffles it before save.
			const stepped = Option.getOrThrow(last)

			if (stepped.kind !== "playing" || final.kind !== "playing")
				throw new Error("Expected the final placement to start the game")

			expect(Option.map(projectDraw({ game: stepped.game }), draw => draw.kind)).toEqual(
				Option.some("deck-pending"),
			)
			expect(projectDraw({ game: final.game })).toEqual(Option.none())

			const turn = viewFor({ room: final, viewer: "A" })

			if (turn.kind !== "playing") throw new Error("Expected a playing view")
			expect(turn.view.turn.kind).toBe("awaiting-roll")
		})

	it("resolves a roll inside the same event, so no stored record waits on dice", () => {
		const { stored } = placeAll(started(["A", "B", "C"]))
		const ready = Option.getOrThrow(Array.last(stored))
		const before = viewFor({ room: ready, viewer: "A" })

		if (before.kind !== "playing" || before.view.turn.kind !== "awaiting-roll")
			throw new Error("Expected seat A to roll")

		const { stepped, stored: rolled } = event(ready, "A", {
			kind: "submit",
			id: 2,
			attempt: before.view.turn.roll,
		})

		if (stepped.kind !== "playing" || rolled.kind !== "playing")
			throw new Error("Expected a playing room")

		expect(Option.map(projectDraw({ game: stepped.game }), draw => draw.kind)).toEqual(
			Option.some("roll-pending"),
		)
		expect(projectDraw({ game: rolled.game })).toEqual(Option.none())
		expect(rolled.version).toBe(ready.version + 1)

		const after = viewFor({ room: rolled, viewer: "A" })

		if (after.kind !== "playing") throw new Error("Expected a playing view")
		expect(after.view.turn.kind).toBe("actions")
	})
})
