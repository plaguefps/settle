import type { Pieces, BoardAttempt } from "./board-renderer"
import type { Model } from "./main"
import type { HexId } from "@settle/game-model"
import { projectSetup, projectGame, type SetupView, type GameView } from "@settle/game-engine"
import { Array, Option } from "effect"

export const setupPieces = ({
	setup,
	robber,
}: {
	readonly setup: SetupView
	readonly robber: HexId
}): Pieces => {
	const progress = setup.progress

	const targets: readonly BoardAttempt[] =
		progress.kind === "complete"
			? []
			: Array.map(
					progress.kind === "settlement"
						? Array.map(progress.legalVertices, vertex => ({ kind: "settlement" as const, vertex }))
						: Array.map(progress.legalEdges, edge => ({ kind: "road" as const, edge })),
					placement => ({
						kind: "setup",
						attempt: { expected: progress.expected, seat: progress.seat, placement },
					}),
				)

	return {
		generation: setup.generation,
		robber,
		roads: setup.roads,
		buildings: Array.map(setup.settlements, piece => ({ ...piece, kind: "settlement" })),
		seats: Array.map(setup.seats, seat => ({ id: seat.id, color: seat.color })),
		targets,
	}
}

export const gamePieces = ({
	game,
	kind,
}: {
	readonly game: GameView
	readonly kind: Model["buildKind"]
}): Pieces => ({
	generation: game.generation,
	robber: game.robber,
	roads: game.roads,
	buildings: game.buildings,
	seats: Array.map(game.seats, seat => ({ id: seat.id, color: seat.color })),
	targets:
		game.turn.kind === "actions"
			? Array.map(
					Array.filter(game.turn.builds, attempt => attempt.target.kind === kind),
					attempt => ({ kind: "build", attempt }),
				)
			: game.turn.kind === "free-roads"
				? Array.map(game.turn.roads, attempt => ({ kind: "free-road", attempt }))
				: game.turn.kind === "moving-robber"
					? Array.map(game.turn.moves, attempt => ({ kind: "robber", attempt }))
					: [],
})

export const sessionPieces = (model: Model): Pieces => {
	const pieces =
		model.session.kind === "placing"
			? setupPieces({
					setup: projectSetup(model.session.setup),
					robber: model.session.setup.board.robber,
				})
			: gamePieces({ game: projectGame({ game: model.session.game }), kind: model.buildKind })

	return Option.isSome(model.pendingBoard) ? { ...pieces, targets: [] } : pieces
}

export const targetOf = (attempt: BoardAttempt) =>
	attempt.kind === "setup"
		? attempt.attempt.placement
		: attempt.kind === "free-road"
			? { kind: "road" as const, edge: attempt.attempt.edge }
			: attempt.attempt.target

export const targetId = (attempt: BoardAttempt) => {
	const target = targetOf(attempt)

	return target.kind === "road" ? target.edge : target.kind === "hex" ? target.hex : target.vertex
}
