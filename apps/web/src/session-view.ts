import type { Pieces, BoardAttempt } from "./board-renderer"
import type { Board, HexId } from "@settle/game-model"
import {
	actingSeat,
	attemptTurn,
	projectDraw,
	projectFor,
	projectSetup,
	type DrawView,
	type PlacementView,
	type PlayerView,
	type SeatCount,
	type SetupView,
	type TurnAttempt,
	type TurnRejection,
} from "@settle/game-engine"
import { Array, Option } from "effect"
import { type Model } from "./main"

/** Setup as a screen shows it: the full local projection, or one seat's placement view. */
export type Placement = SetupView | PlacementView

/**
 * What one screen shows of the table. Hot-seat derives it from its local
 * engine state for the seat that must act; online play derives it from the
 * latest view the room sent this browser's seat.
 */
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
			/** Pending or failed local randomness. The room resolves draws before it sends a view. */
			readonly draw: Option.Option<DrawView>
			/** True while the game accepts turn actions; false while a deck is pending or after victory. */
			readonly running: boolean
			/** Every seat view this screen may act for: all seats in hot-seat, the viewer's own online. */
			readonly seatViews: ReadonlyArray<PlayerView>
			/** Checks a drafted trade before it is sent. Online play leaves the verdict to the room. */
			readonly preview: (
				attempt: TurnAttempt,
			) => Option.Option<
				| { readonly kind: "accepted" }
				| { readonly kind: "rejected"; readonly reason: TurnRejection }
			>
	  }

/** Presentation state both modes keep beside their table. */
export type Ui = Pick<
	Model,
	| "developmentHand"
	| "tradeDraft"
	| "selectedMaritime"
	| "discardDraft"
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
	/** Inputs are disabled while a board is generating or a sent action awaits its reply. */
	readonly busy: boolean
	/** The status line shown while busy. */
	readonly waitText: string
	/** Hot-seat only: the seat count behind the restart controls. */
	readonly local: Option.Option<{ readonly seatCount: SeatCount; readonly generation: number }>
}

export const localTable = (session: Model["session"]): Table => {
	if (session.kind === "placing")
		return {
			kind: "placing",
			board: session.setup.board,
			robber: session.setup.board.robber,
			setup: projectSetup(session.setup),
		}
	const game = session.game

	return {
		kind: "playing",
		board: game.board,
		view: projectFor({ game, viewer: actingSeat({ game }) }),
		draw: projectDraw({ game }),
		running: game.progress.kind === "running",
		seatViews: Array.map(game.seats, seat => projectFor({ game, viewer: seat.id })),
		preview: attempt => Option.some(attemptTurn({ game, attempt })),
	}
}

export const localScreen = (model: Model): Screen => {
	const state = model.session.kind === "placing" ? model.session.setup : model.session.game

	return {
		table: localTable(model.session),
		ui: model,
		busy: Option.isSome(model.pendingBoard),
		waitText: "Generating board. Wait or restart.",
		local: Option.some({ seatCount: state.seatCount, generation: state.generation }),
	}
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

export const screenPieces = (screen: Screen): Pieces => {
	const { table } = screen

	const pieces =
		table.kind === "placing"
			? setupPieces({ setup: table.setup, robber: table.robber })
			: gamePieces({ game: table.view, kind: screen.ui.buildKind })

	return screen.busy ? { ...pieces, targets: [] } : pieces
}

export const sessionPieces = (model: Model): Pieces => screenPieces(localScreen(model))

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
