import type { View } from "@effect/ui"
import type { Html } from "@effect/ui/html"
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
	const { table, ui } = screen
	const pieces = screenPieces(screen)

	return h.section.attr("aria-label", "Initial placement board").children(
		sectionHeading({ eyebrow: "Base game", heading, controls, h }),
		...notices,
		h.div
			.class(
				"mt-6 grid grid-cols-[minmax(240px,310px)_minmax(0,1fr)] items-start gap-6 narrow:grid-cols-[minmax(0,1fr)]",
			)
			.children(
				turnControls({ screen, h }),
				h.div
					.class(
						"relative flex justify-center bg-[radial-gradient(ellipse_at_50%_46%,#f4f6f5_0,var(--color-canvas)_68%)] pb-12 narrow:row-start-1 narrow:pt-3",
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
						...Option.toArray(
							Option.map(ui.renderError, error =>
								h.p
									.attr("role", "alert")
									.class("absolute inset-[40%_20%_auto] text-center")
									.children(error),
							),
						),
						h.div
							.class(
								"absolute inset-x-0 bottom-3.5 flex items-center justify-between text-[11px] tracking-[0.3px] text-[#6b8089] narrow:bottom-0 narrow:text-[9px]",
							)
							.children(
								h.span.children("19 hexes · 18 number discs · 9 ports"),
								h.span
									.class(
										"grid size-9.75 place-items-center rounded-[50%] border border-[#bac9cf] text-[10px] narrow:size-7.25",
									)
									.attr("aria-hidden", String(true))
									.children("N ↑"),
							),
					),
			),
		seatSummaries({ setup: table.kind === "placing" ? table.setup : table.view, h }),
		h.div
			.class(
				"flex items-center justify-between gap-5 border-b border-line pt-4.5 pb-6 narrow:mt-2.5",
			)
			.children(
				h.label
					.class("flex items-center gap-2.25 text-[12px] font-medium narrow:text-[11px]")
					.children(
						h.input
							.id("topology")
							.class(cn(focusRing, "size-4.75 accent-brand"))
							.attr("type", "checkbox")
							.checked(ui.isTopologyVisible)
							.on("input", ({ checked }) => Message.ToggledTopology({ isChecked: checked })),
						h.span.class("cursor-pointer").children("Show topology"),
					),
				h.p
					.class(
						"text-[11px] text-muted narrow:max-w-[150px] narrow:text-right narrow:leading-normal",
					)
					.attr("aria-live", "polite")
					.children(
						ui.isTopologyVisible
							? "54 shared vertices · 72 shared edges"
							: `Robber on hex ${pieces.robber}.`,
					),
			),
	)
}
