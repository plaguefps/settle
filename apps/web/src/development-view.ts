import type { HtmlBuilder } from "foldkit/html"
import {
	DevelopmentCard,
	DevelopmentCost,
	type PlayerView,
	TurnToken,
	type PlayDevelopmentAttempt,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Schema, String } from "effect"
import { Message } from "./message"
import { type Screen } from "./session-view"

const label = (attempt: PlayDevelopmentAttempt) =>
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
	const hand = { ...view.own.development, ...developmentAttempts(view) }
	const expected = { generation: view.generation, revision: view.revision, seat: view.own.id }

	const choice = Option.filter(ui.developmentChoice, choice =>
		Schema.toEquivalence(TurnToken)(choice.expected, expected),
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
			...Option.match(choice, {
				onNone: () =>
					Array.map(
						Array.dedupeWith(resourcePlays, (a, b) => a.kind === b.kind),
						attempt =>
							h.button(
								[
									h.Id(`development-open-${attempt.kind}`),
									h.OnClick(Message.ChoseDevelopment({ choice: attempt })),
								],
								[`Choose ${String.slice(5)(attempt.kind)}`],
							),
					),
				onSome: choice => {
					const candidates = Array.filter(resourcePlays, attempt => attempt.kind === choice.kind)

					return [
						h.label(
							[h.For("development-choice")],
							[`${String.slice(5)(choice.kind)} resource choice`],
						),
						h.select(
							[
								h.Id("development-choice"),
								h.Value(label(choice)),
								h.OnChange(value =>
									Message.ChoseDevelopment({
										choice: Option.getOrElse(
											Array.findFirst(candidates, attempt => label(attempt) === value),
											() => choice,
										),
									}),
								),
							],
							Array.map(candidates, attempt =>
								h.option([h.Value(label(attempt))], [label(attempt)]),
							),
						),
						h.button(
							[h.Disabled(screen.busy), h.OnClick(Message.SubmittedDevelopment({ choice }))],
							["Play selected card"],
						),
						h.button(
							[h.OnClick(Message.CancelledDevelopment({ expected }))],
							["Cancel card choice"],
						),
					]
				},
			}),
		],
	)
}
