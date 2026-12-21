import type { Html } from "effect/ui/html"
import {
	type CardVector,
	DevelopmentCard,
	type PlayDevelopmentAttempt,
	type PlayerView,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { Message } from "../app/message"
import { DiscardHand } from "../app/refs"
import { type Screen } from "../app/screen"
import { developmentWords } from "../app/wording"
import { cn } from "../cn"
import { CardChoice } from "./card-choice"
import { DiscardDraft } from "./discard-draft"
import { action, resourceCard, tag, tightRing } from "./styles"

const tiles = cn("grid w-100 max-w-full grid-cols-5 gap-1.5")

const tileCount = cn("text-17 leading-tight font-bold tabular-nums")

const resourceTiles = (hand: CardVector, h: Html.H<Message>) =>
	h.dl
		.attr("data-slot", "resources")
		.class(tiles)
		.children(
			Array.map(Resource.literals, resource =>
				h.div
					.key(resource)
					.class(resourceCard({ resource }))
					.children(
						h.dt.children(resource),
						h.dd.class(tileCount).children(String(hand[resource])),
					),
			),
		)

type PlayKind = PlayDevelopmentAttempt["kind"]

const playKinds = {
	knight: Option.some<PlayKind>("play-knight"),
	"road-building": Option.some<PlayKind>("play-road-building"),
	"year-of-plenty": Option.some<PlayKind>("play-year-of-plenty"),
	monopoly: Option.some<PlayKind>("play-monopoly"),
	"victory-point": Option.none<PlayKind>(),
} as const satisfies { readonly [Card in DevelopmentCard]: Option.Option<PlayKind> }

const playsOf = (view: PlayerView) =>
	view.turn.kind === "actions" || view.turn.kind === "awaiting-roll" ? view.turn.plays : []

const times = (name: string, count: number) => (count > 1 ? `${name} ×${count}` : name)

const cardLabel = cn(
	"flex min-h-11 items-center gap-1.5 rounded-md border border-line-strong bg-panel px-3 text-14 font-semibold",
)

type DevelopmentCardsInput = {
	readonly screen: Screen
	readonly view: PlayerView
	readonly h: Html.H<Message>
}

/**
 * The development cards this seat holds, always in sight. A card it may play
 * now is a button. A card bought this turn says
 * that it waits for the next one.
 */
const developmentCards = ({ screen, view, h }: DevelopmentCardsInput) => {
	const { at, busy } = screen
	const { development } = view.own
	const plays = playsOf(view)

	return CardChoice(h, {
		props: { at, plays, busy },
		onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
		view: draft => {
			if (Option.isSome(draft.choice)) {
				const { kind, cards } = draft.choice.value
				const first = Array.findFirst(Resource.literals, resource => cards[resource] > 0)

				const title =
					kind === "play-monopoly"
						? "Monopoly: take every card of which resource?"
						: Option.match(first, {
								onNone: () => "Year of Plenty: take which two cards?",
								onSome: resource => `Year of Plenty: 1 ${resource}, and which other card?`,
							})

				return draft
					.picker(
						h.div
							.id("card-choice")
							.attr("role", "group")
							.attr("aria-label", title)
							.class(cn(tightRing, "grid gap-1.5 rounded-md")),
					)
					.children(
						h.p.class(cn("text-14 font-semibold")).attr("aria-live", "polite").children(title),
						h.div.class(cn("flex flex-wrap gap-1.5")).children(
							...Array.map(Resource.literals, resource =>
								draft
									.resource(
										h.button
											.key(resource)
											.id(`choose-${resource}`)
											.attr("type", "button")
											.class(cn(resourceCard({ resource, pressable: true }), "px-2.5 text-14")),
										resource,
									)
									.children(resource),
							),
							draft
								.cancel(h.button.id("choose-cancel").attr("type", "button").class(action()))
								.children("Cancel"),
						),
					)
			}

			const ready = Array.flatMap(DevelopmentCard.literals, card => {
				const count = Array.filter(development.ready, held => held === card).length

				if (count === 0) return []
				const label = times(developmentWords[card].name, count)

				const play = Option.flatMap(playKinds[card], kind =>
					Array.findFirst(plays, play => play.kind === kind),
				)

				const button = h.button
					.attr("type", "button")
					.class(cn(action(), "min-h-11"))
					.children(`Play ${label}`)

				return [
					h.li.key(card).children(
						Option.match(play, {
							onNone: () => h.span.class(cardLabel).children(label),
							onSome: attempt =>
								attempt.kind === "play-monopoly" || attempt.kind === "play-year-of-plenty"
									? draft.open(button.id(attempt.kind), attempt.kind)
									: button
											.id(attempt.kind)
											.disabled(busy)
											.on("click", Message.AttemptedTurn({ attempt })),
						}),
					),
				]
			})

			const bought = Array.flatMap(DevelopmentCard.literals, card => {
				const count = Array.filter(development.new, held => held === card).length

				return count === 0
					? []
					: [
							h.li
								.key(`new-${card}`)
								.class(cardLabel)
								.children(
									times(developmentWords[card].name, count),
									...(Option.isSome(playKinds[card])
										? [h.span.class(tag()).children("next turn")]
										: []),
								),
						]
			})

			return h.ul
				.attr("data-slot", "development-cards")
				.attr("aria-label", "Your development cards")
				.class(cn("flex flex-wrap gap-1.5 empty:hidden"))
				.children(...ready, ...bought)
		},
	})
}

type DiscardTilesInput = {
	readonly screen: Screen
	readonly view: PlayerView
	readonly turn: Extract<PlayerView["turn"], { kind: "discarding" }>
	readonly h: Html.H<Message>
}

const discardTiles = ({ screen, view, turn, h }: DiscardTilesInput) => {
	const { expected, required } = turn
	const { hand } = view.own

	return DiscardDraft(h, {
		// Another seat's discard leaves this seat's token unchanged, so its picks stay.
		key: `${expected.generation}:${expected.revision}:${expected.seat}`,
		props: { expected, required, hand, busy: screen.busy },
		onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
		view: draft =>
			h.div
				.ref(DiscardHand)
				.id("discard-hand")
				.attr("role", "group")
				.attr("aria-label", "Cards to discard")
				.attr("tabindex", String(-1))
				.class(cn(tightRing, "flex min-w-0 flex-wrap gap-x-5 gap-y-2 rounded-md"))
				.children(
					h.div.class(tiles).children(
						Array.map(Resource.literals, resource =>
							draft
								.pick(
									h.button
										.key(resource)
										.id(`discard-${resource}`)
										.attr("type", "button")
										.class(resourceCard({ resource, pressable: true })),
									resource,
								)
								.children(
									h.span.children(resource),
									h.span.class(tileCount).children(String(hand[resource] - draft.picked[resource])),
								),
						),
					),
					h.div.class(cn("flex flex-wrap items-center gap-1.5")).children(
						...Array.flatMap(Resource.literals, resource =>
							draft.picked[resource] === 0
								? []
								: [
										draft
											.keep(
												h.button
													.key(resource)
													.id(`keep-${resource}`)
													.attr("type", "button")
													.attr("aria-label", `Keep one ${resource}`)
													.class(cn(resourceCard({ resource, pressable: true }), "px-2.5 text-14")),
												resource,
											)
											.children(`−${draft.picked[resource]} ${resource}`),
									],
						),
						draft
							.submit(
								h.button
									.id("discard-cards")
									.attr("type", "button")
									.class(action({ tone: "primary" })),
							)
							.children(`Discard ${draft.total} of ${required}`),
					),
				),
	})
}

type HandSectionInput = {
	readonly screen: Screen
	readonly h: Html.H<Message>
}

/** This seat's own cards. While it owes a discard, its resources are the buttons that pick them. */
export const handSection = ({ screen, h }: HandSectionInput) => {
	const { table } = screen

	return h.section
		.attr("data-slot", "hand")
		.attr("aria-label", "Your hand")
		.class(cn("flex flex-wrap items-center gap-x-5 gap-y-1.5"))
		.children(
			h.h2
				.class(cn("-mb-0.5 w-full text-12 leading-tight font-semibold text-muted-strong"))
				.children("Your hand"),
			table.kind === "playing" && table.view.turn.kind === "discarding"
				? discardTiles({ screen, view: table.view, turn: table.view.turn, h })
				: resourceTiles(table.view.own.hand, h),
			...(table.kind === "playing" ? [developmentCards({ screen, view: table.view, h })] : []),
		)
}
