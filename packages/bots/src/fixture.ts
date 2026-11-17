import type { PlacingBotView, PlayingBotView } from "./view"
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	type Game,
	projectFor,
	projectPlacement,
	projectSetup,
	resolveDevelopmentDeck,
	resolveRoll,
	type SeatId,
	type Setup,
	standardDeck,
	startGame,
	type TurnResult,
} from "@settle/game-engine"
import { type Board, createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Result } from "effect"

/**
 * Test fixtures built from real engine projections. Tests then narrow a
 * projected view to the one decision under test.
 */

export const board: Board = await Effect.runPromise(createBaseBoard({ seed: 31 }))

export const placing = ({
	setup,
	viewer,
}: {
	readonly setup: Setup
	readonly viewer: SeatId
}): PlacingBotView => ({
	kind: "placing",
	viewer,
	board: setup.board,
	view: projectPlacement({ setup, viewer }),
})

export const playing = ({
	game,
	viewer,
}: {
	readonly game: Game
	readonly viewer: SeatId
}): PlayingBotView => ({
	kind: "playing",
	viewer,
	board: game.board,
	view: projectFor({ game, viewer }),
})

export const freshSetup = () => createSetup({ board, seatCount: 3, generation: 0 })

const accepted = (result: TurnResult): Game => {
	// A rejected fixture step must fail the test.
	if (result.kind === "rejected") throw new Error(result.reason.kind)

	return result.game
}

/** A three-seat game after first-legal placement with its deck shuffled: seat A to roll. */
export const awaitingRoll = (): Game => {
	let setup = freshSetup()

	for (;;) {
		const { progress } = projectSetup(setup)

		if (progress.kind === "complete") break

		const placement =
			progress.kind === "settlement"
				? {
						kind: "settlement" as const,
						vertex: Option.getOrThrow(Array.head(progress.legalVertices)),
					}
				: { kind: "road" as const, edge: Option.getOrThrow(Array.head(progress.legalEdges)) }

		const result = attemptPlacement({
			setup,
			attempt: { expected: progress.expected, seat: progress.seat, placement },
		})

		// A rejected fixture step must fail the test.
		if (result.kind === "rejected") throw new Error(result.reason.kind)
		setup = result.setup
	}

	const game = Result.getOrThrow(startGame({ setup }))

	// A started game always waits on its deck.
	if (game.progress.kind !== "deck-pending") throw new Error("Expected a pending deck")

	return accepted(
		resolveDevelopmentDeck({ game, request: game.progress.request, deck: standardDeck() }),
	)
}

/** Seat A after rolling `dice` (not a seven): its actions are projected. */
export const afterRoll = (
	dice: readonly [1 | 2 | 3 | 4 | 5 | 6, 1 | 2 | 3 | 4 | 5 | 6] = [1, 2],
) => {
	const game = awaitingRoll()
	const { turn } = projectFor({ game, viewer: "A" })

	// The fixture game always hands seat A the roll.
	if (turn.kind !== "awaiting-roll") throw new Error("Expected seat A to roll")
	const rolled = accepted(attemptTurn({ game, attempt: turn.roll }))

	// A roll attempt always leaves a roll pending.
	if (rolled.progress.kind !== "running" || rolled.progress.activity.kind !== "roll-pending")
		throw new Error("Expected a pending roll")

	return accepted(resolveRoll({ game: rolled, request: rolled.progress.activity.request, dice }))
}
