import type { Pieces } from "../../canvas/board-renderer"
import type { PlayerView, PublicSeat, SeatId, SetupView } from "@settle/game-engine"
import type { Board, HexId } from "@settle/game-model"
import type { RoomSnapshot, SeatColors } from "@settle/protocol"
import { Array, Option } from "effect"
import { viewName } from "../../connections/room"
import { type People, peopleOf } from "../people"
import { type AppModel, mayPlayAgain } from "../root"
import { type BoardAttempt } from "./board-attempt"

/** What one screen shows of the table, from the latest view the room sent this browser's seat. */
export type Table =
	| {
			readonly kind: "setup"
			readonly board: Board
			readonly robber: HexId
			readonly view: SetupView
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
	| "placed"
	| "placementError"
	| "buildKind"
	| "tapped"
	| "lastRoll"
	| "log"
	| "harvest"
	| "flights"
	| "gameLogOpen"
	| "scoreOpen"
>

export type Screen = {
	readonly table: Table
	/** The seats the host gave to bots. */
	readonly bots: ReadonlyArray<SeatId>
	/** The seats whose player is away. */
	readonly absent: ReadonlyArray<SeatId>
	/** The seats whose trade offers this player blocks. */
	readonly blocked: ReadonlyArray<SeatId>
	readonly people: People
	/** The colour each seat plays. */
	readonly colors: SeatColors
	/** The most cards a seat may hold through a seven. */
	readonly cardLimit: number
	readonly ui: Ui
	/** Names the view on screen. It changes with every newer view, and not with the room's clocks. */
	readonly at: string
	/** The room's clocks, as the room last sent them. */
	readonly clocks: RoomSnapshot["clocks"]
	/** What a turn starts with at this table. */
	readonly turnSeconds: number
	/** Inputs are disabled while a sent action awaits its reply or the socket is down. */
	readonly busy: boolean
	/** The way on from a finished game. */
	readonly next: AppModel["nextRoom"] & {
		/** Whether this player may take it: the host, or anyone once the room is there. */
		readonly allowed: boolean
		readonly busy: boolean
	}
}

/** The screen for the view the room last sent this seat. It holds only that seat's own projection. */
export const screenOf = (model: AppModel): Option.Option<Screen> =>
	Option.flatMap(model.held, snapshot => {
		const { stage, bots, absent } = snapshot

		const rest = {
			bots,
			absent,
			blocked: snapshot.blocked,
			people: peopleOf({ ...snapshot, code: model.code }),
			colors: snapshot.colors,
			cardLimit: snapshot.settings.cardLimit,
			ui: model,
			at: viewName(snapshot),
			clocks: snapshot.clocks,
			turnSeconds: snapshot.settings.turnSeconds,
			busy: Option.isSome(model.pending) || model.connection.kind !== "open",
			next: { ...model.nextRoom, allowed: mayPlayAgain(model), busy: model.requesting },
		}

		if (stage.kind === "setup")
			return Option.some({
				...rest,
				table: { kind: "setup", board: stage.board, robber: stage.board.robber, view: stage.view },
			})

		if (stage.kind === "playing")
			return Option.some({
				...rest,
				table: {
					kind: "playing",
					board: stage.board,
					view: stage.view,
					running: stage.view.phase.kind !== "terminal",
				},
			})

		return Option.none()
	})

type SetupPiecesInput = {
	readonly setup: Pick<SetupView, "generation" | "roads" | "settlements">
	readonly robber: HexId
	readonly colors: SeatColors
}

const setupPieces = ({ setup, robber, colors }: SetupPiecesInput): Pieces => ({
	generation: setup.generation,
	robber,
	roads: setup.roads,
	buildings: Array.map(setup.settlements, piece => ({ ...piece, kind: "settlement" })),
	colors,
})

const gamePieces = (game: PlayerView, colors: SeatColors): Pieces => ({
	generation: game.generation,
	robber: game.robber,
	roads: game.roads,
	buildings: game.buildings,
	colors,
})

export const screenPieces = ({ table, colors }: Screen): Pieces =>
	table.kind === "setup"
		? setupPieces({ setup: table.view, robber: table.robber, colors })
		: gamePieces(table.view, colors)

/**
 * The places this seat may press on the board now, each with the attempt it
 * sends. In a normal turn that is every piece the seat can pay for, or only
 * the kind it chose. There are none while a sent action awaits its reply.
 */
export const targetsOf = ({ table, ui, busy }: Screen): ReadonlyArray<BoardAttempt> => {
	if (busy) return []

	if (table.kind === "setup") {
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
				Array.filter(turn.builds, ({ target }) =>
					Option.match(ui.buildKind, { onNone: () => true, onSome: kind => kind === target.kind }),
				),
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
 * Whether the board marks each place only as the pointer reaches it. It does
 * for a piece the player has not chosen, which it may never want to buy.
 * Everything else asks for a place, so all of them show.
 */
export const marksOnHover = ({ table, ui }: Screen) =>
	table.kind === "playing" && table.view.turn.kind === "actions" && Option.isNone(ui.buildKind)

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

/** The seats of the other players, whose offers this one may block. */
export const othersOf = ({ own, seats }: PlayerView): ReadonlyArray<SeatId> =>
	Array.filter(
		Array.map(seats, ({ id }) => id),
		id => id !== own.id,
	)
