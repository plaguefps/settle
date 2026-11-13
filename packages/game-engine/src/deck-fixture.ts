import { type Board } from "@settle/game-model"
import { Array, Option, Result } from "effect"
import { Game, startGame, resolveDevelopmentDeck, standardDeck } from "./game"
import {
	createSetup,
	projectSetup,
	attemptPlacement,
	type SeatCount,
	type SetupGeneration,
} from "./setup"

export function initializeFixtureDeck(game: Game): Game {
	// An unexpected game phase invalidates the fixture and must fail the test.
	if (game.progress.kind !== "deck-pending") throw new Error("Fixture must start with pending deck")

	const result = resolveDevelopmentDeck({
		game,
		request: game.progress.request,
		deck: standardDeck(),
	})

	// A rejected fixture action must abort the test.
	if (result.kind !== "accepted") throw new Error("Fixture deck rejected")

	return result.game
}

/** Plays setup with the first legal targets and starts the game, still deck-pending. */
export function createStartedFixtureGame({
	board,
	seatCount,
	generation,
}: {
	readonly board: Board
	readonly seatCount: SeatCount
	readonly generation: SetupGeneration
}): Game {
	let setup = createSetup({ board, seatCount, generation })

	for (;;) {
		const progress = projectSetup(setup).progress

		// Abort the fixture if completed setup cannot start a game.
		if (progress.kind === "complete") return Result.getOrThrow(startGame({ setup }))

		const placement =
			progress.kind === "settlement"
				? {
						kind: "settlement" as const,
						// Abort the test if the fixture has no required candidate.
						vertex: Option.getOrThrow(Array.head(progress.legalVertices)),
					}
				: // Abort the test if the fixture has no required candidate.
					{ kind: "road" as const, edge: Option.getOrThrow(Array.head(progress.legalEdges)) }

		const result = attemptPlacement({
			setup,
			attempt: { expected: progress.expected, seat: progress.seat, placement },
		})

		// A rejected fixture action must abort the test.
		if (result.kind !== "accepted") throw new Error(result.reason.kind)
		setup = result.setup
	}
}

export function createInitializedFixtureGame({
	board,
	seatCount,
	generation,
}: {
	readonly board: Board
	readonly seatCount: SeatCount
	readonly generation: SetupGeneration
}): Game {
	return initializeFixtureDeck(createStartedFixtureGame({ board, seatCount, generation }))
}
