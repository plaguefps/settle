import type { Document, HtmlBuilder } from "foldkit/html"
import { Button, Checkbox } from "@foldkit/ui"
import { projectSetup, projectGame } from "@settle/game-engine"
import { Array, Option } from "effect"
import { colors, piece, robber, terrains } from "./art"
import { boardView } from "./board"
import { Message, current, type Model } from "./main"
import { sessionPieces } from "./session-view"
import { seatSummaries } from "./setup-view"
import { terrainView } from "./terrain"
import { turnControls } from "./turn-view"

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const view = (model: Model, h: HtmlBuilder<Message>): Document => {
	const state = current(model.session)

	const setup =
		model.session.kind === "placing"
			? projectSetup(model.session.setup)
			: projectGame({ game: model.session.game })

	return {
		title: `Settle · Island ${state.board.seed}`,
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
				h.main(
					[],
					[
						h.section(
							[h.Class("board-section"), h.AriaLabel("Initial placement board")],
							[
								h.div(
									[h.Class("board-heading")],
									[
										h.div(
											[],
											[
												h.p([h.Class("eyebrow")], ["Base game"]),
												h.h1(
													[],
													[model.session.kind === "placing" ? "Initial placement" : "Local turns"],
												),
											],
										),
										h.div(
											[h.Class("controls")],
											[
												h.span(
													[h.Class("seed"), h.AriaLive("polite")],
													[`Seed ${state.board.seed}`],
												),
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
											],
										),
									],
								),
								h.div(
									[h.Class("setup-layout")],
									[
										turnControls({ model, h }),
										h.div(
											[h.Class("board-table")],
											[
												boardView({
													board: state.board,
													animations: {
														generation: state.generation,
														requests: model.animationRequests,
													},
													pieces: sessionPieces(model),
													onAttempt: attempt => Message.AttemptedPlacement({ attempt }),
													onAnimationFinished: Message.FinishedBoardAnimation,
													topology: model.isTopologyVisible,
													h,
													onFailure: Message.FailedBoardRendering,
												}),
												...Option.toArray(
													Option.map(model.renderError, error =>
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
								seatSummaries({ setup, h }),
								h.div(
									[h.Class("board-footer")],
									[
										Checkbox.view(
											{
												id: "topology",
												isChecked: model.isTopologyVisible,
												onToggle: isChecked => Message.ToggledTopology({ isChecked }),
												toView: attributes =>
													h.div(
														[h.Class("topology-control")],
														[
															h.button(
																[...attributes.checkbox, h.Class("check")],
																[model.isTopologyVisible ? "✓" : ""],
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
												model.isTopologyVisible
													? "54 shared vertices · 72 shared edges"
													: `Robber on hex ${sessionPieces(model).robber}.`,
											],
										),
									],
								),
							],
						),
						gallery(h),
					],
				),
				h.footer(
					[h.Class("page-footer")],
					[h.span([], ["Settle"]), h.span([], ["Local base CATAN"])],
				),
			],
		),
	}
}

const gallery = (h: HtmlBuilder<Message>) =>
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
