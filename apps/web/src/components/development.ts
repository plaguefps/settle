import type { Html } from "@effect/ui/html"
import { DevelopmentCard, DevelopmentCost, type PlayerView } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { cn } from "cn"
import { Array, Option, String } from "effect"
import { cardLabel, Message } from "../app/message"
import { type Screen } from "../app/screen"
import { CardChoice } from "./card-choice"
import { button, select } from "./styles"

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
	const { table, at, busy } = screen

	if (table.kind !== "playing" || !table.running) return h.div
	const view = table.view
	const hand = { ...view.own.development, ...developmentAttempts(view) }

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
			onNone: () => h.button.id("buy-development").class(button()).disabled(true),
			onSome: attempt =>
				h.button
					.id("buy-development")
					.class(button())
					.disabled(busy)
					.on("click", Message.AttemptedTurn({ attempt })),
		}).children("Buy development card"),
		h.p.children("Ready cards. Victory points are information and cannot be played."),
		h.ul
			.class(cn("my-list list-disc pl-10"))
			.children(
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
					.class(button())
					.disabled(busy)
					.on("click", Message.AttemptedTurn({ attempt }))
					.children(`Play ${cardLabel(attempt)}`),
		),
		CardChoice(h, {
			props: { at, plays: resourcePlays, busy },
			onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
			view: cardChoice =>
				Option.match(cardChoice.choice, {
					onNone: () =>
						h.div.children(
							Array.map(
								Array.dedupeWith(resourcePlays, (a, b) => a.kind === b.kind),
								play =>
									cardChoice
										.open(h.button.class(button()).id(`development-open-${play.kind}`), play)
										.children(`Choose ${String.slice(5)(play.kind)}`),
							),
						),
					onSome: choice =>
						h.div.children(
							h.label
								.class(cn("font-semibold"))
								.attr("for", "development-choice")
								.children(`${String.slice(5)(choice.kind)} resource choice`),
							cardChoice
								.picker(h.select.class(select).id("development-choice"))
								.children(
									Array.map(cardChoice.candidates, play =>
										h.option.attr("value", cardLabel(play)).children(cardLabel(play)),
									),
								),
							cardChoice.play(h.button.class(button())).children("Play selected card"),
							cardChoice.cancel(h.button.class(button())).children("Cancel card choice"),
						),
				}),
		}),
	)
}
