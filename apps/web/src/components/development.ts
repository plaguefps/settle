import type { Html } from "@effect/ui/html"
import {
	DevelopmentCard,
	DevelopmentCost,
	type PlayerView,
	TurnToken,
	type PlayDevelopmentAttempt,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Schema, String } from "effect"
import { Message } from "../app/message"
import { DevelopmentChoice, DevelopmentOpener } from "../app/refs"
import { type Screen } from "../app/screen"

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
	readonly h: Html.H<Message>
}) => {
	const { table, ui } = screen

	if (table.kind !== "playing" || !table.running) return h.div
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

	return h.section.attr("aria-label", "Development cards").children(
		h.p.children(
			`Development deck: ${view.deck}. Cost: ${Array.join(
				Array.map(
					Array.filter(Resource.literals, resource => DevelopmentCost[resource] > 0),
					resource => `${DevelopmentCost[resource]} ${resource}`,
				),
				", ",
			)}.`,
		),
		Option.match(hand.buy, {
			onNone: () => h.button.id("buy-development").disabled(true),
			onSome: attempt =>
				h.button
					.id("buy-development")
					.disabled(screen.busy)
					.on("click", Message.AttemptedTurn({ attempt })),
		}).children("Buy development card"),
		h.p.children("Ready cards. Victory points are information and cannot be played."),
		h.ul.children(
			Array.map(DevelopmentCard.literals, kind =>
				h.li.children(
					`${kind}: ${Array.filter(hand.ready, card => card === kind).length} ready; ${Array.filter(hand.new, card => card === kind).length} bought this turn`,
				),
			),
		),
		h.p.children(
			"Cards bought this turn cannot be played. Only one action card per turn. Only available plays are offered.",
		),
		...Array.map(
			Array.filter(
				hand.plays,
				play => play.kind === "play-knight" || play.kind === "play-road-building",
			),
			attempt =>
				h.button
					.disabled(screen.busy)
					.on("click", Message.AttemptedTurn({ attempt }))
					.children(`Play ${label(attempt)}`),
		),
		...Option.match(choice, {
			onNone: () =>
				Array.map(
					Array.dedupeWith(resourcePlays, (a, b) => a.kind === b.kind),
					attempt =>
						h.button
							.ref(DevelopmentOpener.at(attempt.kind))
							.id(`development-open-${attempt.kind}`)
							.on("click", Message.ChoseDevelopment({ choice: attempt }))
							.children(`Choose ${String.slice(5)(attempt.kind)}`),
				),
			onSome: choice => {
				const candidates = Array.filter(resourcePlays, attempt => attempt.kind === choice.kind)

				return [
					h.label
						.attr("for", "development-choice")
						.children(`${String.slice(5)(choice.kind)} resource choice`),
					h.select
						.ref(DevelopmentChoice)
						.id("development-choice")
						.value(label(choice))
						.on("change", ({ value }) =>
							Message.ChoseDevelopment({
								choice: Option.getOrElse(
									Array.findFirst(candidates, attempt => label(attempt) === value),
									() => choice,
								),
							}),
						)
						.children(
							Array.map(candidates, attempt =>
								h.option.attr("value", label(attempt)).children(label(attempt)),
							),
						),
					h.button
						.disabled(screen.busy)
						.on("click", Message.SubmittedDevelopment({ choice }))
						.children("Play selected card"),
					h.button
						.on("click", Message.CancelledDevelopment({ expected }))
						.children("Cancel card choice"),
				]
			},
		}),
	)
}
