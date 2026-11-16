import type { HtmlBuilder } from "foldkit/html"
import {
	DevelopmentCard,
	DevelopmentCost,
	type PlayerView,
	type PlayDevelopmentAttempt,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, String } from "effect"
import { choiceOf, chosenPlay, type DevelopmentChoice, Message } from "./message"
import { developmentShown } from "./online"
import { type Screen } from "./session-view"

const label = (attempt: PlayDevelopmentAttempt | DevelopmentChoice) =>
	attempt.kind === "play-monopoly"
		? attempt.resource
		: attempt.kind === "play-year-of-plenty"
			? Array.join(
					Array.map(
						Array.filter(Resource.literals, resource => attempt.cards[resource] > 0),
						resource => `${attempt.cards[resource]} ${resource}`,
					),
					", ",
				)
			: String.slice(5)(attempt.kind)

export const developmentAttempts = (view: PlayerView) =>
	view.turn.kind === "actions"
		? { buy: view.turn.buy, plays: view.turn.plays }
		: { buy: Option.none(), plays: view.turn.kind === "awaiting-roll" ? view.turn.plays : [] }

export const developmentControls = ({
	screen,
	h,
}: {
	readonly screen: Screen
	readonly h: HtmlBuilder<Message>
}) => {
	const { table, ui } = screen

	if (table.kind !== "playing" || !table.running) return h.div([], [])
	const view = table.view

	return Option.match(
		// Shown to the seat whose turn it is. With its own offer open, the projected turn offers no
		// buy or play, so those controls stay disabled.
		Option.liftPredicate(view, developmentShown),
		{
			onNone: () => h.div([], []),
			onSome: view => {
				const hand = { ...view.own.development, ...developmentAttempts(view) }
				const revealed = ui.developmentHand

				const chosen = Option.flatMap(revealed, draft =>
					Option.flatMap(draft.choice, choice => chosenPlay({ plays: hand.plays, choice })),
				)

				const resourcePlays = Array.filter(
					hand.plays,
					play => play.kind === "play-monopoly" || play.kind === "play-year-of-plenty",
				)

				return h.section(
					[h.AriaLabel("Development cards")],
					[
						h.p(
							[],
							[
								`Development deck: ${view.deck}. Cost: ${Array.join(
									Array.map(
										Array.filter(Resource.literals, resource => DevelopmentCost[resource] > 0),
										resource => `${DevelopmentCost[resource]} ${resource}`,
									),
									", ",
								)}.`,
							],
						),
						h.button(
							[
								h.Id("buy-development"),
								h.Disabled(Option.isNone(hand.buy) || screen.busy),
								...Option.toArray(
									Option.map(hand.buy, attempt => h.OnClick(Message.AttemptedTurn({ attempt }))),
								),
							],
							["Buy development card"],
						),
						h.button(
							[
								h.Id("reveal-development"),
								h.OnClick(
									Option.isSome(revealed)
										? Message.ConcealedDevelopment()
										: Message.RevealedDevelopment(),
								),
							],
							[
								Option.isSome(revealed)
									? "Hide development hand"
									: `Reveal seat ${view.own.id} development hand`,
							],
						),
						...Option.toArray(
							Option.map(revealed, draft =>
								h.div(
									[],
									[
										h.p([], ["Ready cards. Victory points are information and cannot be played."]),
										h.ul(
											[],
											Array.map(DevelopmentCard.literals, kind =>
												h.li(
													[],
													[
														`${kind}: ${Array.filter(hand.ready, card => card === kind).length} ready; ${Array.filter(hand.new, card => card === kind).length} bought this turn`,
													],
												),
											),
										),
										h.p(
											[],
											[
												"Cards bought this turn cannot be played. Only one action card per turn. Only available plays are offered.",
											],
										),
										...Array.map(
											Array.filter(
												hand.plays,
												play => play.kind === "play-knight" || play.kind === "play-road-building",
											),
											attempt =>
												h.button(
													[h.Disabled(screen.busy), h.OnClick(Message.AttemptedTurn({ attempt }))],
													[`Play ${label(attempt)}`],
												),
										),
										...(Option.isNone(draft.choice)
											? Array.map(
													Array.dedupeWith(resourcePlays, (a, b) => a.kind === b.kind),
													attempt =>
														h.button(
															[
																h.Id(`development-open-${attempt.kind}`),
																h.OnClick(
																	Message.ChoseDevelopment({
																		id: draft.id,
																		choice: choiceOf(attempt),
																	}),
																),
															],
															[`Choose ${String.slice(5)(attempt.kind)}`],
														),
												)
											: [
													h.label(
														[h.For("development-choice")],
														[`${String.slice(5)(draft.choice.value.kind)} resource choice`],
													),
													h.select(
														[
															h.Id("development-choice"),
															h.Value(label(draft.choice.value)),
															h.OnChange(value =>
																Message.ChoseDevelopment({
																	id: draft.id,
																	choice: Option.flatMap(
																		Array.findFirst(
																			resourcePlays,
																			attempt =>
																				Option.isSome(draft.choice) &&
																				attempt.kind === draft.choice.value.kind &&
																				label(attempt) === value,
																		),
																		choiceOf,
																	),
																}),
															),
														],
														Array.map(
															Array.filter(
																resourcePlays,
																attempt =>
																	Option.isSome(draft.choice) &&
																	attempt.kind === draft.choice.value.kind,
															),
															attempt => h.option([h.Value(label(attempt))], [label(attempt)]),
														),
													),
													h.button(
														[
															h.Disabled(screen.busy || Option.isNone(chosen)),
															...Option.toArray(
																Option.map(chosen, attempt =>
																	h.OnClick(
																		Message.SubmittedDevelopment({ id: draft.id, attempt }),
																	),
																),
															),
														],
														["Play selected card"],
													),
													h.button(
														[h.OnClick(Message.CancelledDevelopment({ id: draft.id }))],
														["Cancel card choice"],
													),
												]),
									],
								),
							),
						),
					],
				)
			},
		},
	)
}
