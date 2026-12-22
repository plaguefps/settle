import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { type CardVector, DevelopmentCard, type PlayerView } from "@settle/game-engine"
import { type Resource } from "@settle/game-model"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { landedHand } from "../../app/events/flights"
import { Message } from "../../app/message"
import { type Screen } from "../../app/table/screen"
import { addCard, noCards } from "../../lib/cards"
import { cn } from "../../lib/cn"
import { developmentWords } from "../../lib/wording"
import { type Draft } from "../trade/trade"
import { developmentPicture, glyph } from "../ui/glyph"
import { cardFace, countChip, focusRing, held } from "../ui/styles"
import { playsOf } from "./card-choice"
import { type Choice, playOf } from "./mats"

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

/** A development card's frame, by whether this seat may play it now. */
const developmentCard = cva(
	cn(
		focusRing,
		"relative block h-28 w-23 rounded-xl transition-transform duration-160 ease-out enabled:active:scale-98 laptop:h-23 laptop:w-19 phone:h-20.5 phone:w-17 phone:rounded-lg",
	),
	{ variants: { playable: { true: "shadow-playable", false: "shadow-card" } } },
)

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
	readonly view: PlayerView
	readonly choice: Choice
	readonly place: (index: number) => number
	readonly h: Html.H<Message>
}

/** The development cards this seat holds. Pressing one opens what it does, and the button that plays it. */
const developmentCards = ({ cards, view, choice, place, h }: DevelopmentCardsInput) => {
	const plays = playsOf(view)

	const drawn = ({ card, count, fresh }: Held) => {
		const { name, does } = developmentWords[card]
		const soon = fresh && card !== "victory-point"
		const playable = !fresh && Option.isSome(playOf(card)(plays))

		return choice
			.open(
				h.button
					.key("press")
					.id(`card-${card}${fresh ? "-new" : ""}`)
					.attr("type", "button")
					.class(developmentCard({ playable })),
				{ card, fresh },
			)
			.children(
				h.span
					.class(
						cn(
							"flex size-full flex-col overflow-hidden rounded-xl border-5 border-white bg-white laptop:border-4 phone:rounded-lg phone:border-3",
						),
					)
					.children(
						h.span
							.class(cn("block min-h-0 flex-1", soon && "opacity-75 saturate-35"))
							.children(developmentPicture(h, card)),
						h.span
							.class(
								cn(
									"grid min-h-5.5 flex-none place-items-center border-t-2 border-ink bg-paper px-1.5 text-13 leading-none font-extrabold tracking-tight text-balance text-ink laptop:min-h-5 laptop:text-12 phone:min-h-4.5 phone:px-1 phone:text-11",
								),
							)
							.children(
								h.span.children(
									name,
									...(count > 1 ? [h.span.class(cn("sr-only")).children(` ×${count}`)] : []),
								),
							),
					),
				h.span.class(cn("sr-only")).children(". "),
				h.span
					.class(
						soon
							? cn(
									"absolute top-2 left-1/2 -translate-x-1/2 rounded-md bg-ink px-1.5 py-1 text-11 leading-none font-bold whitespace-nowrap text-white",
								)
							: cn("sr-only"),
					)
					.children(soon ? "Next turn" : does),
				...(count > 1
					? [h.span.attr("aria-hidden", "true").class(cardBadge).children(String(count))]
					: []),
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
				}).children(drawn(item)),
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
