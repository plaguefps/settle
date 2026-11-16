import { standardDeck } from "@settle/game-engine"
import { Game, actingSeat, projectFor, startGame } from "@settle/game-engine"
import { createSetup, projectSetup, attemptPlacement, type SeatCount } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Option } from "effect"
import { Array, Result, Schema } from "effect"
import { Effect } from "effect"
import { initializeFixtureDeck } from "../../../packages/game-engine/src/deck-fixture"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

export const completedSetup = (seatCount: SeatCount) => {
	let setup = createSetup({ board, seatCount, generation: 0 })

	for (let index = 0; index < seatCount * 4; index++) {
		const progress = projectSetup(setup).progress

		// Abort the test when the fixture does not reach the required state.
		if (progress.kind === "complete") throw new Error("Early completion")

		const placement =
			progress.kind === "road"
				? { kind: "road" as const, edge: progress.legalEdges[0]! }
				: { kind: "settlement" as const, vertex: progress.legalVertices[0]! }

		const result = attemptPlacement({
			setup,
			attempt: { expected: progress.expected, seat: progress.seat, placement },
		})

		// A rejected fixture action must abort the test.
		if (result.kind !== "accepted") throw new Error("Invalid fixture")
		setup = result.setup
	}

	return setup
}

export const purchaseGame = () => {
	// Abort the fixture if completed setup cannot start a game.
	const game = initializeFixtureDeck(Result.getOrThrow(startGame({ setup: completedSetup(3) })))

	return Schema.decodeSync(Game)({
		...game,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: { kind: "after-roll", dice: [1, 1] }, actionCardUsed: false },
			activity: { kind: "ready", offer: Option.none() },
		},
		seats: Array.map(game.seats, seat =>
			seat.id === "A"
				? { ...seat, hand: { lumber: 5, brick: 5, wool: 5, grain: 5, ore: 5 } }
				: seat,
		),
	})
}

/** The view a client of the seat that must act next receives. */
export const actingView = (game: Game) => projectFor({ game, viewer: actingSeat({ game }) })
