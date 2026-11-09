import type { Document, HtmlBuilder } from "foldkit/html"
import { Button, Checkbox } from "@foldkit/ui"
import { Array } from "effect"
import { colors, piece, robber, terrains } from "./art"
import { boardView } from "./board"
import { Message, type Model } from "./main"

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
	title: `Settle · Island ${model.seed}`,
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
					h.span([h.Class("edition")], ["THE ISLAND TABLE / BASE EDITION"]),
				],
			),
			h.main(
				[],
				[
					h.section(
						[h.Class("board-section"), h.AriaLabel("Generated board preview")],
						[
							h.div(
								[h.Class("board-heading")],
								[
									h.div(
										[],
										[
											h.p([h.Class("eyebrow")], ["A NEW SHORE, EVERY TIME"]),
											h.h1([], ["Your island awaits."]),
										],
									),
									h.div(
										[h.Class("controls")],
										[
											h.span([h.Class("seed"), h.AriaLive("polite")], [`SEED ${model.seed}`]),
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
								[h.Class("board-table")],
								[
									boardView({ board: model.board, topology: model.topology, h }),
									h.div(
										[h.Class("board-caption")],
										[
											h.span([], ["19 hexes · 9 harbors · endless possibilities"]),
											h.span([h.Class("compass"), h.AriaHidden(true)], ["N ↑"]),
										],
									),
								],
							),
							h.div(
								[h.Class("board-footer")],
								[
									Checkbox.view(
										{
											id: "topology",
											isChecked: model.topology,
											onToggle: isChecked => Message.ToggledTopology({ isChecked }),
											toView: attributes =>
												h.div(
													[h.Class("topology-control")],
													[
														h.button(
															[...attributes.checkbox, h.Class("check")],
															[model.topology ? "✓" : ""],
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
											model.topology
												? "54 shared vertices · 72 shared edges"
												: "A fresh base board. Ready to explore.",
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
				[
					h.span([], ["SETTLE / BUILT FOR THE TABLE"]),
					h.span([], ["Board preview · No game in progress"]),
				],
			),
		],
	),
})

const gallery = (h: HtmlBuilder<Message>) =>
	h.section(
		[h.Class("gallery"), h.AriaLabel("Terrain and piece gallery")],
		[
			h.div(
				[h.Class("gallery-heading")],
				[
					h.div(
						[],
						[
							h.p([h.Class("eyebrow")], ["KNOW YOUR ISLAND"]),
							h.h2([], ["The pieces of possibility."]),
						],
					),
					h.p([], ["Six landscapes. Four colors. A world to build."]),
				],
			),
			h.div(
				[h.Class("terrain-grid")],
				Array.map(terrains, t =>
					h.article(
						[h.Class("terrain-card")],
						[
							h.img([
								h.Src(`/terrains/ui_terrain_${t.name}.webp`),
								h.Alt(`${t.label} terrain tile`),
								h.Width("512"),
								h.Height("416"),
							]),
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
							h.p([h.Class("eyebrow")], ["THE BUILDING KIT"]),
							h.h3([], ["Small pieces.\nGrand plans."]),
							h.p([], ["Roads connect. Settlements begin. Cities grow."]),
							h.p(
								[h.Class("specimen-note")],
								["Display specimens only. Nothing is placed on the board."],
							),
						],
					),
					h.div(
						[h.Class("piece-grid")],
						[
							h.div(
								[h.Class("piece-row column-headings")],
								[
									h.span([], ["COLOR"]),
									h.span([], ["ROAD"]),
									h.span([], ["SETTLEMENT"]),
									h.span([], ["CITY"]),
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
							h.p([], ["At home in the desert.\nFor now."]),
						],
					),
				],
			),
		],
	)
