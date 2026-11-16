import type { Document, Html, HtmlBuilder } from "foldkit/html"
import { Button, Checkbox } from "@foldkit/ui"
import { Array, Option } from "effect"
import { colors, piece, robber, terrains } from "./art"
import { boardView } from "./board"
import { type Model } from "./main"
import { Message } from "./message"
import { generationOf, localScreen, screenPieces, type Screen } from "./session-view"
import { seatSummaries } from "./setup-view"
import { terrainView } from "./terrain"
import { turnControls } from "./turn-view"

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const view = (model: Model, h: HtmlBuilder<Message>): Document => {
	const screen = localScreen(model)
	const seed = screen.table.board.seed

	return page({
		title: `Settle · Island ${seed}`,
		footer: "Local base CATAN",
		h,
		content: [
			tableSection({
				screen,
				h,
				heading: model.session.kind === "placing" ? "Initial placement" : "Local turns",
				controls: [
					h.span([h.Class("seed"), h.AriaLive("polite")], [`Seed ${seed}`]),
					Button.view(
						{
							onClick: Message.ClickedNewBoard(),
							toView: attributes =>
								h.button(
									[...attributes.button, h.Class("new-board")],
									["New board", h.span([h.AriaHidden(true)], ["↻"])],
								),
						},
						h,
					),
					h.a([h.Href("/online"), h.Class("play-online")], ["Play online"]),
				],
				notices: [],
			}),
			gallery(h),
		],
	})
}

/** The page frame shared by hot-seat, lobby, and online play. */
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

/**
 * The board, seat panels, and turn controls for one screen. Hot-seat and
 * online play both render through here; only the screen they derive differs.
 */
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

export const gallery = (h: HtmlBuilder<Message>) =>
	h.section(
		[h.Class("gallery"), h.AriaLabel("Terrain and piece gallery")],
		[
			h.div(
				[h.Class("gallery-heading")],
				[
					h.div(
						[],
						[h.p([h.Class("eyebrow")], ["Terrain and artwork"]), h.h2([], ["Tiles and pieces"])],
					),
					h.p([], ["Base game terrain and four player colors."]),
				],
			),
			h.div(
				[h.Class("terrain-grid")],
				Array.map(terrains, t =>
					h.article(
						[h.Class("terrain-card")],
						[
							h.svg(
								[
									h.ViewBox("-72 -59 144 118"),
									h.Role("img"),
									h.AriaLabel(`${t.label} terrain tile`),
								],
								[terrainView({ terrain: t.name, clipId: `gallery-${t.name}`, h })],
							),
							h.h3([], [t.label]),
							h.p([], [t.resource]),
						],
					),
				),
			),
			h.div(
				[h.Class("piece-kit")],
				[
					h.div(
						[h.Class("kit-intro")],
						[
							h.p([h.Class("eyebrow")], ["Player supply"]),
							h.h3([], ["Player pieces"]),
							h.p([], ["15 roads, 5 settlements, and 4 cities per color."]),
							h.p([h.Class("specimen-note")], ["Display specimens for future board placement."]),
						],
					),
					h.div(
						[h.Class("piece-grid")],
						[
							h.div(
								[h.Class("piece-row column-headings")],
								[
									h.span([], ["Color"]),
									h.span([], ["Road"]),
									h.span([], ["Settlement"]),
									h.span([], ["City"]),
								],
							),
							...Array.map(colors, color =>
								h.div(
									[h.Class("piece-row")],
									[
										h.span(
											[h.Class("color-name")],
											[
												h.i([h.Style({ background: color.value }), h.AriaHidden(true)], []),
												color.name,
											],
										),
										...Array.map(["road", "settlement", "city"] as const, kind =>
											h.svg(
												[
													h.ViewBox("-40 -46 92 76"),
													h.Role("img"),
													h.AriaLabel(`${color.name} ${kind}`),
													h.Color(color.value),
												],
												[piece({ kind, h })],
											),
										),
									],
								),
							),
						],
					),
					h.div(
						[h.Class("robber-card")],
						[
							h.svg(
								[h.ViewBox("-30 -30 60 65"), h.Role("img"), h.AriaLabel("Robber piece")],
								[robber(h)],
							),
							h.h3([], ["The robber"]),
							h.p([], ["Starts on the desert."]),
						],
					),
				],
			),
		],
	)
