import type { Pieces } from "../canvas/board-renderer"
import type { PlacementView, PlayerView, PublicSeat, SeatId } from "@settle/game-engine"
import type { Board, HexId } from "@settle/game-model"
import { Array, Option } from "effect"
import { viewName } from "../connections/room"
import { type BoardAttempt } from "./board-attempt"
import { type AppModel } from "./root"

/** What one screen shows of the table, from the latest view the room sent this browser's seat. */
export type Table =
	| {
			readonly kind: "placing"
			readonly board: Board
			readonly robber: HexId
			readonly view: PlacementView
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
	"animationRequests" | "placementError" | "buildKind" | "lastRoll" | "log" | "renderError"
>

export type Screen = {
	readonly table: Table
	/** The seats the host gave to bots. */
	readonly bots: ReadonlyArray<SeatId>
	/** The seats whose player is away. */
	readonly absent: ReadonlyArray<SeatId>
	readonly ui: Ui
	/** Names the view on screen. It changes with every newer view, and not with the room's clocks. */
	readonly at: string
	/** Inputs are disabled while a sent action awaits its reply or the socket is down. */
	readonly busy: boolean
}

/** The screen for the view the room last sent this seat. It holds only that seat's own projection. */
export const screenOf = (model: AppModel): Option.Option<Screen> =>
	Option.flatMap(model.held, frame => {
		const { view, bots, absent } = frame

		const rest = {
			bots,
			absent,
			ui: model,
			at: viewName(frame),
			busy: Option.isSome(model.pending) || model.connection.kind !== "open",
		}

		if (view.kind === "placing")
			return Option.some({
				...rest,
				table: { kind: "placing", board: view.board, robber: view.board.robber, view: view.view },
			})

		if (view.kind === "playing")
			return Option.some({
				...rest,
				table: {
					kind: "playing",
					board: view.board,
					view: view.view,
					running: view.view.phase.kind !== "terminal",
				},
			})

		return Option.none()
	})

type SeatColors = ReadonlyArray<Pieces["seats"][number]>

const seatColors = (seats: SeatColors) => Array.map(seats, ({ id, color }) => ({ id, color }))

export const setupPieces = ({
	setup,
	robber,
}: {
	readonly setup: Pick<PlacementView, "generation" | "roads" | "settlements"> & {
		readonly seats: SeatColors
	}
	readonly robber: HexId
}): Pieces => ({
	generation: setup.generation,
	robber,
	roads: setup.roads,
	buildings: Array.map(setup.settlements, piece => ({ ...piece, kind: "settlement" })),
	seats: seatColors(setup.seats),
})

export const gamePieces = (game: PlayerView): Pieces => ({
	generation: game.generation,
	robber: game.robber,
	roads: game.roads,
	buildings: game.buildings,
	seats: seatColors(game.seats),
})

export const screenPieces = ({ table }: Screen): Pieces =>
	table.kind === "placing"
		? setupPieces({ setup: table.view, robber: table.robber })
		: gamePieces(table.view)

/**
 * The places this seat may press on the board now, each with the attempt it
 * sends. Setup, free roads and the robber are forced, so theirs always show.
 * A piece to buy shows its places only once the player chose it. Nothing
 * shows while a sent action awaits its reply.
 */
export const targetsOf = ({ table, ui, busy }: Screen): ReadonlyArray<BoardAttempt> => {
	if (busy) return []

	if (table.kind === "placing") {
		const { progress } = table.view

		if (progress.kind === "complete" || progress.kind === "waiting") return []

		return Array.map(
			progress.kind === "settlement"
				? Array.map(progress.legalVertices, vertex => ({ kind: "settlement" as const, vertex }))
				: Array.map(progress.legalEdges, edge => ({ kind: "road" as const, edge })),
			placement => ({
				kind: "setup",
				attempt: { expected: progress.expected, seat: progress.seat, placement },
			}),
		)
	}

	const { turn } = table.view

	switch (turn.kind) {
		case "actions":
			return Array.map(
				Array.filter(turn.builds, ({ target }) => Option.contains(ui.buildKind, target.kind)),
				attempt => ({ kind: "build", attempt }),
			)
		case "free-roads":
			return Array.map(turn.roads, attempt => ({ kind: "free-road", attempt }))
		case "moving-robber":
			return Array.map(turn.moves, attempt => ({ kind: "robber", attempt }))
		default:
			return []
	}
}

/**
 * A seat's points. The others' hidden Victory Point cards are not known, but
 * the viewer reads its own total, and everyone reads the winner's.
 */
export const pointsOf =
	({ own, winner }: PlayerView) =>
	({ id, points }: PublicSeat) => {
		if (Option.isSome(winner) && winner.value.seat === id) return winner.value.total

		if (own.id !== id) return points

		return (
			points +
			Array.filter(
				Array.appendAll(own.development.ready, own.development.new),
				kind => kind === "victory-point",
			).length
		)
	}
