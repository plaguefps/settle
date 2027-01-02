import { type Board } from "@settle/game-model"
import { Array, Option, Result } from "effect"
import { Game, startGame, resolveDevelopmentDeck, standardDeck } from "./game"
import {
	createSetup,
	projectSetup,
	attemptPlacement,
	type SeatCount,
	type Setup,
	type SetupGeneration,
} from "./setup"

type FixtureGameInput = {
	readonly board: Board
	readonly seatCount: SeatCount
	readonly generation: SetupGeneration
}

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

/** Plays setup to its end with the first legal targets. */
export function completeFixtureSetup(empty: Setup): Setup {
	let setup = empty

	for (;;) {
		const progress = projectSetup(setup).progress

		if (progress.kind === "complete") return setup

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

/** A game after a setup played that way, still deck-pending. */
export function createStartedFixtureGame(input: FixtureGameInput): Game {
	// Abort the fixture if completed setup cannot start a game.
	return Result.getOrThrow(startGame({ setup: completeFixtureSetup(createSetup(input)) }))
}

export function createInitializedFixtureGame(input: FixtureGameInput): Game {
	return initializeFixtureDeck(createStartedFixtureGame(input))
}
