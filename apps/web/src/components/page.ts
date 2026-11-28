import type { View } from "@effect/ui"
import type { Html } from "@effect/ui/html"
import { Option } from "effect"
import { Message } from "../app/message"
import { generationOf, screenPieces, type Screen } from "../app/screen"
import { boardView } from "./board"
import { seatSummaries } from "./seat-summaries"
import { turnControls } from "./turn"

/** The page frame shared by the lobby and online play. */
export const page = ({
	footer,
	content,
	h,
}: {
	readonly footer: string
	readonly content: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}) =>
	h.div.class("table").children(
		h.header.class("masthead").children(
			h.a
				.attr("href", "/")
				.class("wordmark")
				.children(h.span.class("mark").attr("aria-hidden", String(true)).children("⬡"), "Settle"),
			h.span.class("edition").children("Base CATAN board"),
		),
		h.main.children(...content),
		h.footer.class("page-footer").children(h.span.children("Settle"), h.span.children(footer)),
	)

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

	return h.section
		.class("board-section")
		.attr("aria-label", "Initial placement board")
		.children(
			h.div
				.class("board-heading")
				.children(
					h.div.children(h.p.class("eyebrow").children("Base game"), h.h1.children(heading)),
					h.div.class("controls").children(...controls),
				),
			...notices,
			h.div.class("setup-layout").children(
				turnControls({ screen, h }),
				h.div.class("board-table").children(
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
							h.p.attr("role", "alert").class("board-error").children(error),
						),
					),
					h.div
						.class("board-caption")
						.children(
							h.span.children("19 hexes · 18 number discs · 9 ports"),
							h.span.class("compass").attr("aria-hidden", String(true)).children("N ↑"),
						),
				),
			),
			seatSummaries({ setup: table.kind === "placing" ? table.setup : table.view, h }),
			h.div.class("board-footer").children(
				h.label.class("topology-control").children(
					h.input
						.id("topology")
						.class("check")
						.attr("type", "checkbox")
						.checked(ui.isTopologyVisible)
						.on("input", ({ checked }) => Message.ToggledTopology({ isChecked: checked })),
					h.span.children("Show topology"),
				),
				h.p
					.class("topology-note")
					.attr("aria-live", "polite")
					.children(
						ui.isTopologyVisible
							? "54 shared vertices · 72 shared edges"
							: `Robber on hex ${pieces.robber}.`,
					),
			),
		)
}
