import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { type CardVector, DevelopmentCard, type PlayerView } from "@settle/game-engine"
import { type Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { arrivingAt, landedHand } from "../../app/events/flights"
import { Message } from "../../app/message"
import { type Screen } from "../../app/table/screen"
import { addCard, noCards } from "../../lib/cards"
import { cn } from "../../lib/cn"
import { developmentWords } from "../../lib/wording"
import { type Draft } from "../trade/trade"
import { glyph } from "../ui/glyph"
import { cardFace, countChip, focusRing, held } from "../ui/styles"
import { cardWords, developmentFace, developmentText } from "./development-card"
import { type Choice } from "./mats"

type Fan = { readonly from: number; readonly count: number }

const holder = (h: Html.H<Message>, key: string, { from, count }: Fan) =>
	h.li
		.key(key)
		.class(cn("held -mx-1.25 phone:-mx-1.5"))
		.style({ "--from-middle": String(from), "--count": String(count) })

const stackClass = cn(
	focusRing,
	"stack relative block h-28 rounded-xl transition-transform duration-160 ease-out laptop:h-23 phone:h-20.5",
)

const cardBadge = cn(
	countChip,
	"absolute -top-2.5 -right-1 h-7.5 min-w-7.5 text-18 phone:h-6 phone:min-w-6 phone:text-15",
)

/** The cards of one resource, as a stack with its count. A single card needs no number. */
const stackFace = (h: Html.H<Message>, resource: Resource, count: number) => [
	...Array.makeBy(Math.min(count, 5), layer =>
		h.span
			.key(String(layer))
			.attr("data-slot", "card")
			.class(
				cn(
					cardFace({ resource }),
					"stacked absolute top-0 grid h-full place-items-center rounded-xl border-5 border-white shadow-card laptop:border-4 phone:rounded-lg phone:border-3",
				),
			)
			.style({ "--layer": String(layer) })
			.children(
				h.span.class(cn("size-16 laptop:size-12 phone:size-11")).children(glyph(h, resource)),
			),
	),
	h.span
		.key("count")
		.attr("data-slot", "count")
		.class(count > 1 ? cardBadge : cn("sr-only"))
		.children(h.span.children(String(count), h.span.class(cn("sr-only")).children(` ${resource}`))),
]

type ResourceStacksInput = {
	readonly screen: Screen
	readonly hand: CardVector
	/** The same hand without the cards still in the air. */
	readonly landed: CardVector
	/** The trade this seat may put together, on a view that lets it. */
	readonly draft: Option.Option<Draft>
	readonly place: (index: number) => number
	readonly h: Html.H<Message>
}

const resourceStacks = ({
	screen: { table },
	hand,
	landed,
	draft,
	place,
	h,
}: ResourceStacksInput) => {
	const mayOpen = table.kind === "playing" && table.view.turn.kind === "actions"

	const stack = (resource: Resource): View.Content<Message> => {
		// The hand has made room for a first card that is still on its way.
		if (landed[resource] === 0) return h.span.key("room").class(stackClass)

		const face = stackFace(h, resource, landed[resource])

		const button = () =>
			h.button
				.key("press")
				.id(`hand-${resource}`)
				.attr("type", "button")
				.attr("title", "Trade one")
				.class(cn(stackClass, "text-left enabled:active:scale-98"))

		return Option.match(draft, {
			onNone: () =>
				h.span
					.key("lying")
					.class(stackClass)
					.children(...face),
			onSome: draft =>
				Option.isSome(draft.terms)
					? draft.add(button(), "give", resource).children(...face)
					: mayOpen
						? draft
								.openWith(button(), resource, {
									give: addCard(resource)(noCards),
									receive: noCards,
								})
								.children(...face)
						: h.span
								.key("lying")
								.class(stackClass)
								.children(...face),
		})
	}

	return h.ul
		.attr("data-slot", "resources")
		.attr("aria-label", "Your resources")
		.class(cn("flex items-end empty:hidden"))
		.children(
			...Array.map(held(hand), (resource, index) =>
				holder(h, resource, { from: place(index), count: Math.max(1, landed[resource]) })
					.attr("data-resource", resource)
					.attr("aria-hidden", landed[resource] === 0 ? "true" : "false")
					.children(stack(resource)),
			),
		)
}

type Held = { readonly card: DevelopmentCard; readonly count: number; readonly fresh: boolean }

const grouped = (cards: ReadonlyArray<DevelopmentCard>, fresh: boolean): ReadonlyArray<Held> =>
	Array.filter(
		Array.map(DevelopmentCard.literals, card => ({
			card,
			fresh,
			count: Array.filter(cards, held => held === card).length,
		})),
		({ count }) => count > 0,
	)

const playsOf = (view: PlayerView) =>
	view.turn.kind === "actions" || view.turn.kind === "awaiting-roll" ? view.turn.plays : []

type DevelopmentCardsInput = {
	readonly cards: ReadonlyArray<Held>
	readonly screen: Screen
	readonly view: PlayerView
	readonly choice: Choice
	readonly place: (index: number) => number
	readonly h: Html.H<Message>
}

/** The development cards this seat holds. One it may play now is a button. */
const developmentCards = ({ cards, screen, view, choice, place, h }: DevelopmentCardsInput) => {
	const plays = playsOf(view)
	const arriving = arrivingAt({ flights: screen.ui.flights, seat: view.own.id })

	const drawn = ({ card, count, fresh }: Held): View.Content<Message> => {
		const { play } = cardWords[card]
		const { name } = developmentWords[card]
		const onWay = fresh ? Array.filter(arriving, flight => flight.card === card).length : 0

		// The hand has made room for a first card that is still on its way.
		if (onWay >= count)
			return h.span.key("room").class(cn("invisible", developmentFace({ playable: false })))

		const face = developmentText({ card, count: count - onWay, fresh, h })

		return play.pipe(
			Option.filter(() => !fresh),
			Option.flatMap(kind => Array.findFirst(plays, play => play.kind === kind)),
			Option.match({
				onNone: () =>
					h.span
						.key("lying")
						.class(developmentFace({ playable: false }))
						.children(...face),
				onSome: attempt => {
					const button = h.button
						.key("press")
						.id(attempt.kind)
						.attr("type", "button")
						.attr("aria-label", `Play ${name}`)
						.class(developmentFace({ playable: true }))
						.children(...face)

					return attempt.kind === "play-monopoly" || attempt.kind === "play-year-of-plenty"
						? choice.open(button, attempt.kind)
						: button.disabled(screen.busy).on("click", Message.AttemptedTurn({ attempt }))
				},
			}),
		)
	}

	return h.ul
		.attr("data-slot", "development-cards")
		.attr("aria-label", "Your development cards")
		.class(cn("flex items-end empty:hidden"))
		.children(
			...Array.map(cards, (item, index) =>
				holder(h, `${item.card}-${item.fresh ? "new" : "ready"}`, {
					from: place(index),
					count: 1,
				})
					.attr("data-card", item.card)
					.attr("data-fresh", item.fresh ? "true" : "false")
					.children(drawn(item)),
			),
		)
}

type HandInput = {
	readonly screen: Screen
	readonly draft: Option.Option<Draft>
	/** The choice a card may ask for. During placement nobody holds one. */
	readonly choice: Option.Option<Choice>
	readonly h: Html.H<Message>
}

/** This seat's own cards, fanned. On its turn, pressing a resource starts a trade with it. */
export const handFan = ({ screen, draft, choice, h }: HandInput) => {
	const { table } = screen
	const { id, hand } = table.view.own
	const landed = landedHand({ flights: screen.ui.flights, seat: id })(hand)
	const stacks = held(hand).length

	const cards =
		table.kind === "playing"
			? [
					...grouped(table.view.own.development.ready, false),
					...grouped(table.view.own.development.new, true),
				]
			: []

	const middle = (stacks + cards.length - 1) / 2

	return h.section
		.attr("data-slot", "hand")
		.attr("aria-label", "Your hand")
		.class(cn("mb-2 flex min-h-29.5 max-w-full items-end justify-center phone:min-h-24"))
		.children(
			resourceStacks({ screen, hand, landed, draft, place: index => index - middle, h }),
			...(table.kind === "playing"
				? Option.match(choice, {
						onNone: () => [],
						onSome: choice => [
							developmentCards({
								cards,
								screen,
								view: table.view,
								choice,
								place: index => stacks + index - middle,
								h,
							}),
						],
					})
				: []),
		)
}
