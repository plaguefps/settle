import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { cn } from "cn"
import { Option } from "effect"
import { Message } from "../app/message"
import { generationOf, screenPieces, type Screen } from "../app/screen"
import { boardView } from "./board"
import { sectionHeading } from "./page"
import { seatSummaries } from "./seat-summaries"
import { focusRing } from "./styles"
import { turnControls } from "./turn"

export const tableSection = ({
	screen,
	h,
	heading,
	controls,
	notices,
}: {
	readonly screen: Screen
	readonly h: Html.H<Message>
	readonly heading: string
	readonly controls: ReadonlyArray<View.Content<Message>>
	readonly notices: ReadonlyArray<View.Content<Message> | false>
}) => {
	const { table, ui, bots, removable, busy } = screen
	const pieces = screenPieces(screen)

	return h.section.attr("aria-label", "Initial placement board").children(
		sectionHeading({ eyebrow: "Base game", heading, controls, h }),
		...notices,
		h.div.class(cn("mt-6 grid grid-cols-table items-start gap-6 narrow:grid-cols-1")).children(
			turnControls({ screen, h }),
			h.div
				.class(
					cn("relative flex justify-center bg-board-glow pb-12 narrow:row-start-1 narrow:pt-3"),
				)
				.children(
					boardView({
						board: table.board,
						animations: { generation: generationOf(table), requests: ui.animationRequests },
						pieces,
						onAttempt: attempt => Message.AttemptedPlacement({ attempt }),
						onAnimationFinished: Message.FinishedBoardAnimation,
						topology: ui.isTopologyVisible,
						h,
						onFailure: Message.FailedBoardRendering,
					}),
					...ui.renderError.pipe(
						Option.map(error =>
							h.p
								.attr("role", "alert")
								.class(cn("absolute inset-x-1/5 top-2/5 text-center"))
								.children(error),
						),
						Option.toArray,
					),
					h.div
						.class(
							cn(
								"absolute inset-x-0 bottom-3.5 flex items-center justify-between text-11 tracking-caption text-caption narrow:bottom-0 narrow:text-9",
							),
						)
						.children(
							h.span.children("19 hexes · 18 number discs · 9 ports"),
							h.span
								.class(
									cn(
										"grid size-9.75 place-items-center rounded-full border border-line-soft text-10 narrow:size-7.25",
									),
								)
								.attr("aria-hidden", "true")
								.children("N ↑"),
						),
				),
		),
		seatSummaries({
			setup: table.kind === "placing" ? table.setup : table.view,
			bots,
			removable,
			busy,
			h,
		}),
		h.div
			.class(
				cn(
					"flex items-center justify-between gap-5 border-b border-line pt-4.5 pb-6 narrow:mt-2.5",
				),
			)
			.children(
				h.label.class(cn("flex items-center gap-2.25 text-12 font-medium narrow:text-11")).children(
					h.input
						.id("topology")
						.class(cn(focusRing, "size-4.75 accent-brand"))
						.attr("type", "checkbox")
						.checked(ui.isTopologyVisible)
						.on("input", ({ checked }) => Message.ToggledTopology({ isChecked: checked })),
					h.span.class(cn("cursor-pointer")).children("Show topology"),
				),
				h.p
					.class(cn("text-11 text-muted narrow:max-w-note narrow:text-right narrow:leading-normal"))
					.attr("aria-live", "polite")
					.children(
						ui.isTopologyVisible
							? "54 shared vertices · 72 shared edges"
							: `Robber on hex ${pieces.robber}.`,
					),
			),
	)
}
