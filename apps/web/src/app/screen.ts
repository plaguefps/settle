import type { Pieces, BoardAttempt } from "../canvas/board-renderer"
import type {
	PlacementView,
	PlayerView,
	SeatId,
	SetupAttempt,
	SetupView,
} from "@settle/game-engine"
import type { Board, HexId } from "@settle/game-model"
import { Array, Option } from "effect"
import { viewName } from "../connections/room"
import { type BuildKind } from "./message"
import { removableSeats, type AppModel } from "./root"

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
	AppModel,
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
	/** The seats bots hold. */
	readonly bots: ReadonlyArray<SeatId>
	/** The seats this browser's player may remove. */
	readonly removable: ReadonlyArray<SeatId>
	readonly ui: Ui
	/** Names the view on screen. It changes with every newer view, and not with the room's clocks. */
	readonly at: string
	/** Inputs are disabled while a sent action awaits its reply or the socket is down. */
	readonly busy: boolean
	/** The status line shown while busy. */
	readonly waitText: string
}

/** The screen for the view the room last sent this seat. It holds only that seat's own projection. */
export const screenOf = (model: AppModel): Option.Option<Screen> =>
	Option.flatMap(model.held, frame => {
		const { view, bots } = frame
		const removable = removableSeats(model)
		const at = viewName(frame)
		const busy = Option.isSome(model.pending) || model.connection.kind !== "open"

		const waitText = Option.isSome(model.pending)
			? "Sending your action. Wait for the room."
			: "Not connected to the room. See the connection status above."

		if (view.kind === "placing")
			return Option.some({
				table: { kind: "placing", board: view.board, robber: view.board.robber, setup: view.view },
				bots,
				removable,
				ui: model,
				at,
				busy,
				waitText,
			})

		if (view.kind === "playing")
			return Option.some({
				table: {
					kind: "playing",
					board: view.board,
					view: view.view,
					running: view.view.phase.kind !== "terminal",
				},
				bots,
				removable,
				ui: model,
				at,
				busy,
				waitText,
			})

		return Option.none()
	})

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

export const placementChoices = ({
	board,
	setup,
}: {
	readonly board: Board
	readonly setup: Placement
}) => {
	const progress = setup.progress

	if (progress.kind === "complete" || progress.kind === "waiting") return []

	const targets =
		progress.kind === "settlement"
			? Array.map(progress.legalVertices, vertex => ({ kind: "settlement" as const, vertex }))
			: Array.map(progress.legalEdges, edge => ({ kind: "road" as const, edge }))

	return Array.map(targets, placement => {
		const settlement = placement.kind === "settlement"
		const id = settlement ? placement.vertex : placement.edge

		// Legal placement targets come from this board; a missing ID means mismatched projections.
		const marker = settlement
			? `V${Option.getOrThrow(Array.findFirstIndex(board.vertices, item => item.id === id)) + 1}`
			: `E${Option.getOrThrow(Array.findFirstIndex(board.edges, item => item.id === id)) + 1}`

		const adjacent = Array.filter(board.hexes, hex =>
			settlement
				? Array.some(hex.vertices, vertex => vertex === id)
				: Array.some(hex.edges, edge => edge === id),
		)

		return {
			attempt: {
				expected: progress.expected,
				seat: progress.seat,
				placement,
			} satisfies SetupAttempt,
			id,
			label: `${marker} (${id}) · ${Array.join(
				Array.map(adjacent, hex =>
					hex.face.terrain === "desert" ? "desert" : `${hex.face.terrain} ${hex.face.number}`,
				),
				", ",
			)}`,
		}
	})
}
