import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import {
	type CardVector,
	DevelopmentCard,
	type PlayerView,
	type TradeOffer,
} from "@settle/game-engine"
import { type Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { arrivingAt, landedHand } from "../../app/events/flights"
import { Message } from "../../app/message"
import { type Screen } from "../../app/table/screen"
import { addCard, noCards, totalOf } from "../../lib/cards"
import { cn } from "../../lib/cn"
import { formatCount, seatColors } from "../../lib/wording"
import { type Draft } from "../trade/trade"
import { glyph } from "../ui/glyph"
import { cardBadge, cardFace, focusRing, held } from "../ui/styles"
import { playsOf } from "./card-choice"
import { developmentCard, developmentFace } from "./development-card"
import { type Choice, playOf } from "./mats"

type Fan = {
	/** Its place in the hand, from the left. */
	readonly index: number
	/** How far that is from the middle of the hand. */
	readonly from: number
	readonly count: number
}

/**
 * One stack or card. A hand too wide for its place closes up: each but the first gives way, and slides
 * under the one before it, so its count stays in sight.
 */
const holder = (h: Html.H<Message>, key: string, { index, from, count }: Fan) =>
	h.li
		.key(key)
		.class(cn("held -mx-1.25 flex justify-end *:shrink-0 phone:-mx-1.5", index > 0 && "min-w-0"))
		.style({
			"--index": String(index),
			"--from-middle": String(from),
			"--count": String(count),
		})

const stackClass = cn(
	focusRing,
	"stack relative block h-28 rounded-xl transition-transform duration-160 ease-out laptop:h-23 phone:h-20.5",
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
					"stacked absolute top-0 grid h-full place-items-center rounded-xl border-5 border-white shadow-card transition-colors duration-200 ease-out in-data-[over=true]:border-main laptop:border-4 phone:rounded-lg phone:border-3",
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
	readonly wanted: Option.Option<TradeOffer>
	readonly place: (index: number) => Pick<Fan, "index" | "from">
	readonly h: Html.H<Message>
}

const resourceStacks = ({
	screen: { table },
	hand,
	landed,
	draft,
	wanted,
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
				.attr("title", "Trade one")
				.class(cn(stackClass, "text-left not-data-disabled:active:scale-98"))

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
		.class(cn("contents"))
		.style(
			Option.match(wanted, {
				onNone: () => ({}),
				onSome: ({ from }) => ({ "--paint": `var(--color-seat-${seatColors[from]})` }),
			}),
		)
		.children(
			...Array.map(held(hand), (resource, index) =>
				holder(h, resource, { ...place(index), count: Math.max(1, landed[resource]) })
					.attr("data-resource", resource)
					.attr(
						"data-wanted",
						String(Option.exists(wanted, ({ terms }) => terms.receive[resource] > 0)),
					)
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

type DevelopmentCardsInput = {
	readonly cards: ReadonlyArray<Held>
	readonly screen: Screen
	readonly view: PlayerView
	readonly choice: Choice
	readonly place: (index: number) => Pick<Fan, "index" | "from">
	readonly h: Html.H<Message>
}

/** The development cards this seat holds. Pressing one opens what it does, and the button that plays it. */
const developmentCards = ({ cards, screen, view, choice, place, h }: DevelopmentCardsInput) => {
	const plays = playsOf(view)
	const arriving = arrivingAt({ flights: screen.ui.flights, seat: view.own.id })

	const drawn = ({ card, count, fresh }: Held): View.Content<Message> => {
		const playable = !fresh && Option.isSome(playOf(card)(plays))
		const onWay = fresh ? Array.filter(arriving, flight => flight.card === card).length : 0

		// The hand has made room for a first card that is still on its way.
		if (onWay >= count)
			return h.span.key("room").class(cn("invisible", developmentCard({ playable: false })))

		return choice
			.open(
				h.button
					.key("press")
					.id(`card-${card}${fresh ? "-new" : ""}`)
					.class(developmentCard({ playable })),
				{ card, fresh },
			)
			.children(...developmentFace({ card, count: count - onWay, fresh, h }))
	}

	return h.ul
		.attr("data-slot", "development-cards")
		.attr("aria-label", "Your development cards")
		.class(cn("contents"))
		.children(
			...Array.map(cards, (item, index) =>
				holder(h, `${item.card}-${item.fresh ? "new" : "ready"}`, {
					...place(index),
					count: 1,
				})
					.attr("data-card", item.card)
					.attr("data-fresh", item.fresh ? "true" : "false")
					.children(drawn(item)),
			),
		)
}

type OverLimitInput = {
	readonly count: number
	readonly limit: number
	readonly h: Html.H<Message>
}

/**
 * Says how many cards to spend before a seven would take half of the hand. It takes no room, and starts
 * at the left edge of the hand: resources lie there, so it hides no development card's name.
 */
const overLimit = ({ count, limit, h }: OverLimitInput) =>
	h.div
		.key("over-limit")
		.class(cn("pointer-events-none relative z-22 w-0"))
		.children(
			h.p
				.attr("data-slot", "over-limit")
				.class(
					cn(
						"absolute -bottom-3 -left-4 over-limit rounded-lg bg-main px-2.5 py-0.5 text-17 font-bold whitespace-nowrap text-white shadow-card phone:-bottom-1 phone:px-2 phone:text-14",
					),
				)
				.children(
					h.span.class(cn("sr-only")).children(`${formatCount("card")(count)}, `),
					`${count - limit} over the limit`,
				),
		)

type HandInput = {
	readonly screen: Screen
	readonly draft: Option.Option<Draft>
	/** The choice a card may ask for. During placement nobody holds one. */
	readonly choice: Option.Option<Choice>
	/** The offer that waits for this seat's answer. The cards it asks for rise from the rest. */
	readonly wanted: Option.Option<TradeOffer>
	readonly h: Html.H<Message>
}

/** This seat's own cards, fanned. On its turn, pressing a resource starts a trade with it. */
export const handFan = ({ screen, draft, choice, wanted, h }: HandInput) => {
	const { table } = screen
	const { id, hand } = table.view.own
	const landed = landedHand({ flights: screen.ui.flights, seat: id })(hand)
	const stacks = held(hand).length
	// Cards in the air do not count yet, as at the other places.
	const count = totalOf(landed)
	const isOver = count > screen.cardLimit && (table.kind === "setup" || table.running)

	const cards =
		table.kind === "playing"
			? [
					...grouped(table.view.own.development.ready, false),
					...grouped(table.view.own.development.new, true),
				]
			: []

	const middle = (stacks + cards.length - 1) / 2

	const place = (index: number) => ({ index, from: index - middle })

	return h.section
		.attr("data-slot", "hand")
		.attr("aria-label", "Your hand")
		.attr("data-over", isOver ? "true" : "false")
		.class(
			cn(
				"relative isolate hand-under-sheet phone:z-1 mb-2 flex min-h-29.5 max-w-full items-end justify-center px-10 phone:mb-1 select-none phone:min-h-21.5 phone:pt-2.5 phone:px-6",
			),
		)
		.children(
			...(isOver ? [overLimit({ count, limit: screen.cardLimit, h })] : []),
			resourceStacks({ screen, hand, landed, draft, wanted, place, h }),
			...(table.kind === "playing"
				? Option.match(choice, {
						onNone: () => [],
						onSome: choice => [
							developmentCards({
								cards,
								screen,
								view: table.view,
								choice,
								place: index => place(stacks + index),
								h,
							}),
						],
					})
				: []),
		)
}
