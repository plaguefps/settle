import type { Message } from "../../app/message"
import type { Pieces } from "../../canvas/board-renderer"
import type { Board } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { Array, Option } from "effect"
import { svgBoard } from "../../canvas/svg-board"

/** A hex as a player names it, such as `forest 8`. */
export const hexName = ({ face }: Board["hexes"][number]) =>
	face.terrain === "desert" ? "desert" : `${face.terrain} ${face.number}`

type BoardViewInput = {
	readonly pieces: Pieces
	/** The keys of the pieces put down while this tab watched. */
	readonly placed: ReadonlyArray<string>
	readonly board: Board
	/** The roll that is paying, whose tiles light up. */
	readonly rolled: Option.Option<number>
	readonly h: Html.H<Message>
}

export const boardView = ({ board, pieces, placed, rolled, h }: BoardViewInput) =>
	svgBoard({
		board,
		pieces,
		placed,
		rolled,
		ariaLabel: Option.match(
			Array.findFirst(board.hexes, hex => hex.id === pieces.robber),
			{ onNone: () => "Board.", onSome: hex => `Board. The robber is on ${hexName(hex)}.` },
		),
		h,
	})
