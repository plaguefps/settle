import type { Pieces, BoardAttempt } from "./board-renderer"
import type { PlacementView, PlayerView, SetupView } from "@settle/game-engine"
import type { Board, HexId } from "@settle/game-model"
import { Array } from "effect"
import { type BuildKind } from "./message"
import { type OnlineModel } from "./online"

/** Setup as a screen shows it: the full projection in tests, or one seat's placement view. */
export type Placement = SetupView | PlacementView

/** What one screen shows of the table, from the latest view the room sent this browser's seat. */
export type Table =
	| {
			readonly kind: "placing"
			readonly board: Board
			readonly robber: HexId
			readonly setup: Placement
	  }
	| {
			readonly kind: "playing"
			readonly board: Board
			readonly view: PlayerView
			/** False after victory. */
			readonly running: boolean
	  }

type Ui = Pick<
	OnlineModel,
	| "animationRequests"
	| "placementError"
	| "selectedAttempt"
	| "buildKind"
	| "log"
	| "isTopologyVisible"
	| "renderError"
>

export type Screen = {
	readonly table: Table
	readonly ui: Ui
	/** Names the view on screen. It changes with every newer view, and not with the room's clocks. */
	readonly at: string
	/** Inputs are disabled while a sent action awaits its reply or the socket is down. */
	readonly busy: boolean
	/** The status line shown while busy. */
	readonly waitText: string
}

export const generationOf = (table: Table) =>
	table.kind === "placing" ? table.setup.generation : table.view.generation

export const setupPieces = ({
	setup,
	robber,
}: {
	readonly setup: Placement
	readonly robber: HexId
}): Pieces => {
	const progress = setup.progress

	const targets: readonly BoardAttempt[] =
		progress.kind === "complete" || progress.kind === "waiting"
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
	readonly game: PlayerView
	readonly kind: BuildKind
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

export const screenPieces = (screen: Screen): Pieces => {
	const { table } = screen

	const pieces =
		table.kind === "placing"
			? setupPieces({ setup: table.setup, robber: table.robber })
			: gamePieces({ game: table.view, kind: screen.ui.buildKind })

	return screen.busy ? { ...pieces, targets: [] } : pieces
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
