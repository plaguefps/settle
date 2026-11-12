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
	if (game.progress.kind !== "deck-pending") throw new Error("Fixture must start with pending deck")

	const result = resolveDevelopmentDeck({
		game,
		request: game.progress.request,
		deck: standardDeck(),
	})

	if (result.kind !== "accepted") throw new Error("Fixture deck rejected")

	return result.game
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
	let setup = createSetup({ board, seatCount, generation })

	for (;;) {
		const progress = projectSetup(setup).progress

		if (progress.kind === "complete")
			return initializeFixtureDeck(Result.getOrThrow(startGame({ setup })))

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

		if (result.kind !== "accepted") throw new Error(result.reason.kind)
		setup = result.setup
	}
}
