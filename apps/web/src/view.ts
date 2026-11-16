import type { Document, Html, HtmlBuilder } from "foldkit/html"
import { Checkbox } from "@foldkit/ui"
import { Option } from "effect"
import { boardView } from "./board"
import { Message } from "./message"
import { generationOf, screenPieces, type Screen } from "./session-view"
import { seatSummaries } from "./setup-view"
import { turnControls } from "./turn-view"

/** The page frame shared by the lobby and online play. */
export const page = ({
	title,
	footer,
	content,
	h,
}: {
	readonly title: string
	readonly footer: string
	readonly content: ReadonlyArray<Html>
	readonly h: HtmlBuilder<Message>
}): Document => ({
	title,
	body: h.div(
		[h.Class("table")],
		[
			h.header(
				[h.Class("masthead")],
				[
					h.a(
						[h.Href("/"), h.Class("wordmark")],
						[h.span([h.Class("mark"), h.AriaHidden(true)], ["⬡"]), "Settle"],
					),
					h.span([h.Class("edition")], ["Base CATAN board"]),
				],
			),
			h.main([], [...content]),
			h.footer([h.Class("page-footer")], [h.span([], ["Settle"]), h.span([], [footer])]),
		],
	),
})

export const tableSection = ({
	screen,
	h,
	heading,
	controls,
	notices,
}: {
	readonly screen: Screen
	readonly h: HtmlBuilder<Message>
	readonly heading: string
	readonly controls: ReadonlyArray<Html>
	readonly notices: ReadonlyArray<Html>
}) => {
	const { table, ui } = screen
	const pieces = screenPieces(screen)

	return h.section(
		[h.Class("board-section"), h.AriaLabel("Initial placement board")],
		[
			h.div(
				[h.Class("board-heading")],
				[
					h.div([], [h.p([h.Class("eyebrow")], ["Base game"]), h.h1([], [heading])]),
					h.div([h.Class("controls")], [...controls]),
				],
			),
			...notices,
			h.div(
				[h.Class("setup-layout")],
				[
					turnControls({ screen, h }),
					h.div(
						[h.Class("board-table")],
						[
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
									h.p([h.Role("alert"), h.Class("board-error")], [error]),
								),
							),
							h.div(
								[h.Class("board-caption")],
								[
									h.span([], ["19 hexes · 18 number discs · 9 ports"]),
									h.span([h.Class("compass"), h.AriaHidden(true)], ["N ↑"]),
								],
							),
						],
					),
				],
			),
			seatSummaries({ setup: table.kind === "placing" ? table.setup : table.view, h }),
			h.div(
				[h.Class("board-footer")],
				[
					Checkbox.view(
						{
							id: "topology",
							isChecked: ui.isTopologyVisible,
							onToggle: isChecked => Message.ToggledTopology({ isChecked }),
							toView: attributes =>
								h.div(
									[h.Class("topology-control")],
									[
										h.button(
											[...attributes.checkbox, h.Class("check")],
											[ui.isTopologyVisible ? "✓" : ""],
										),
										h.span([...attributes.label], ["Show topology"]),
									],
								),
						},
						h,
					),
					h.p(
						[h.Class("topology-note"), h.AriaLive("polite")],
						[
							ui.isTopologyVisible
								? "54 shared vertices · 72 shared edges"
								: `Robber on hex ${pieces.robber}.`,
						],
					),
				],
			),
		],
	)
}
