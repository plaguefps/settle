import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Option } from "effect"
import { Message } from "../app/message"
import { screenPieces, type Screen } from "../app/screen"
import { cn } from "../cn"
import { actionPanel } from "./actions"
import { boardView } from "./board"
import { boardTargets } from "./board-targets"
import { gameLog } from "./game-log"
import { handSection } from "./hand"
import { seatSummaries } from "./seat-summaries"
import { bankStock, piecesLeft } from "./stock"
import { turnStatus } from "./turn-status"

const boardBox = ({ screen, h }: { readonly screen: Screen; readonly h: Html.H<Message> }) => {
	const { table, ui } = screen

	return h.div
		.class(cn("relative mx-auto w-full max-w-board narrow:-order-1 narrow:max-w-none"))
		.children(
			boardView({
				board: table.board,
				animations: { generation: table.view.generation, requests: ui.animationRequests },
				pieces: screenPieces(screen),
				onAnimationFinished: Message.FinishedBoardAnimation,
				h,
				onFailure: Message.FailedBoardRendering,
			}),
			boardTargets({ screen, h }),
			...ui.renderError.pipe(
				Option.map(error =>
					h.p
						.attr("role", "alert")
						.class(cn("absolute inset-x-1/5 top-2/5 text-center"))
						.children(error),
				),
				Option.toArray,
			),
		)
}

/**
 * The game screen. A wide window puts the actions and the log to the left of
 * the board; a narrow one stacks status, players, board, hand, actions, log.
 */
export const tableSection = ({
	screen,
	banner,
	clock,
	h,
}: {
	readonly screen: Screen
	readonly banner: View.Content<Message>
	readonly clock: View.Content<Message>
	readonly h: Html.H<Message>
}) => {
	const { table, ui } = screen

	return h.section
		.attr("aria-label", "Game")
		.class(cn("grid grid-cols-1 gap-2.5"))
		.children(
			h.h1
				.class(cn("sr-only"))
				.children(table.kind === "placing" ? "Initial placement" : "Game in play"),
			banner,
			h.div.class(cn("grid grid-cols-table gap-4 narrow:grid-cols-1 narrow:gap-2.5")).children(
				h.div
					.class(
						cn(
							"col-start-2 row-start-1 grid min-w-0 grid-cols-1 content-start gap-2.5 narrow:col-start-1",
						),
					)
					.children(
						turnStatus({ screen, clock, h }),
						seatSummaries({ screen, h }),
						h.div
							.class(
								cn(
									"grid grid-cols-board items-center gap-3 narrow:grid-cols-1 narrow:items-stretch narrow:gap-1.5",
								),
							)
							.children(bankStock({ table, h }), boardBox({ screen, h }), piecesLeft({ table, h })),
						handSection({ screen, h }),
					),
				h.aside
					.attr("aria-label", "Actions and log")
					.class(
						cn(
							"col-start-1 row-start-1 flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-panel p-3 text-14 leading-normal narrow:row-start-2",
						),
					)
					.children(
						...(table.kind === "playing" ? [actionPanel({ screen, view: table.view, h })] : []),
						gameLog({ log: ui.log, h }),
					),
			),
		)
}
