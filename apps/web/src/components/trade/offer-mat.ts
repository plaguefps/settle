import type { CardVector, PlayerTurn, PlayerView, SeatId, TradeOffer } from "@settle/game-engine"
import type { Resource } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { SeatColor } from "@settle/protocol"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { Message } from "../../app/message"
import { TradeClose } from "../../app/refs"
import { type Place } from "../../app/table/places"
import { othersOf, type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { formatCards, lackingWords } from "../../lib/wording"
import { Countdown } from "../table/clock"
import { glyph } from "../ui/glyph"
import { pressable } from "../ui/pressable"
import { seatMark } from "../ui/seat-mark"
import { Prompt, sheetView } from "../ui/sheet"
import {
	button,
	cardBadge,
	cardFace,
	cardRow,
	held,
	matActions,
	note,
	paper,
	slipLine,
} from "../ui/styles"
import { swapSign } from "../ui/swap-sign"
import { type Draft, offerOf, questionOf } from "./trade"

type Responding = Extract<PlayerTurn, { kind: "responding" }>

/** An offer to this seat, and what the seat may do about it. */
type Asked = {
	readonly offer: TradeOffer
	readonly turn: Responding
	readonly hand: CardVector
	readonly busy: boolean
}

const askedOf = ({
	view,
	busy,
}: {
	readonly view: PlayerView
	readonly busy: boolean
}): Option.Option<Asked> => {
	const { turn, own } = view

	return turn.kind === "responding"
		? Option.map(offerOf(view), offer => ({ offer, turn, hand: own.hand, busy }))
		: Option.none()
}

/** The offer that waits for this seat's answer, if one does. */
export const pendingOffer = ({ turn, ...view }: PlayerView) =>
	turn.kind === "responding" && turn.current.kind === "pending"
		? offerOf({ turn, ...view })
		: Option.none()

/** The cards one kind shows side by side, and what is over them is a number. */
const shownCards = 3

/** How much of a card shows from under the next one of its kind. */
const step = 0.5

/** The most card widths that lie side by side at a good size. With more, each kind is one card. */
const roomFor = 4.5

/** How the cards of both sides are drawn: how many of a kind, and how many card widths they take. */
const layoutOf = ({ give, receive }: TradeOffer["terms"]) => {
	const counts = Array.appendAll(
		Array.map(held(give), resource => give[resource]),
		Array.map(held(receive), resource => receive[resource]),
	)

	const widthWith = (most: number) =>
		Array.reduce(counts, 0, (sum, count) => sum + 1 + (Math.min(count, most) - 1) * step)

	const most = widthWith(shownCards) > roomFor ? 1 : shownCards

	return { most, units: widthWith(most) }
}

type StackInput = {
	readonly resource: Resource
	readonly count: number
	/** How many of them this seat can lay down. */
	readonly has: number
	readonly most: number
	readonly h: Html.H<Message>
}

/** The cards of one kind, each partly over the one before. One this seat lacks is an empty place for it. */
const stack = ({ resource, count, has, most, h }: StackInput) => {
	const drawn = Math.min(count, most)
	// However few are drawn, the last one shows that some are missing.
	const real = has >= count ? drawn : Math.min(has, drawn - 1)

	return h.span.class(cn("relative flex")).children(
		...Array.makeBy(drawn, index =>
			h.span
				.key(String(index))
				.attr("data-slot", index < real ? "offer-card" : "missing-card")
				.class(
					cn(
						"offer-card grid aspect-card flex-none place-items-center rounded-xl phone:rounded-lg",
						index < real
							? cn(cardFace({ resource }), "border-4 border-white shadow-card")
							: "border-3 border-dashed border-ink/40 bg-paper",
					),
				)
				.children(
					h.span
						.class(cn("size-3/4", index >= real && "opacity-35 grayscale"))
						.children(glyph(h, resource)),
				),
		),
		...(count > drawn
			? [h.span.key("count").class(cn(cardBadge, "z-1")).children(String(count))]
			: []),
	)
}

type SideInput = {
	readonly title: string
	readonly cards: CardVector
	/** This seat's hand, on the side it pays from. */
	readonly hand: Option.Option<CardVector>
	readonly most: number
	readonly h: Html.H<Message>
}

const side = ({ title, cards, hand, most, h }: SideInput) => {
	const kinds = held(cards)

	return h.div
		.key(title)
		.class(cn("grid justify-items-center gap-2"))
		.children(
			h.p.class(cn("text-18 leading-6 font-bold")).children(title),
			h.span.class(cn("sr-only")).children(formatCards(cards)),
			h.span
				.attr("aria-hidden", "true")
				.class(cn("flex items-start gap-2"))
				.children(
					...Array.map(kinds, resource => {
						const count = cards[resource]

						const has = Option.match(hand, {
							onNone: () => count,
							onSome: hand => hand[resource],
						})

						return h.span
							.key(resource)
							.class(cn("grid justify-items-center gap-1.5"))
							.children(
								stack({ resource, count, has, most, h }),
								// What is short is told in words below.
								...(Option.isSome(hand) && has >= count
									? [
											h.span
												.key("have")
												.attr("data-slot", "have")
												.class(
													cn(
														"text-center text-15 leading-tight font-semibold text-soft",
														// Beside others it breaks rather than push them apart.
														kinds.length > 1 ? "w-0 min-w-full text-balance" : "whitespace-nowrap",
													),
												)
												.children(`You have ${has}`),
										]
									: []),
							)
					}),
				),
		)
}

type WordsInput = {
	readonly asked: Asked
	/** What the table calls the player who offers. */
	readonly name: string
	readonly draft: Draft
	readonly h: Html.H<Message>
}

/** Why there is no Accept, a sentence for each reason. */
const refusal = ({ offer, turn, hand }: Asked) => {
	if (Option.isSome(turn.accept)) return []

	const lacking = lackingWords({ asked: offer.terms.receive, hand })

	return lacking.length > 0 ? lacking : ["You cannot accept this offer."]
}

/** What changes hands, each way. The words over it are heard from the turn's status line, so only this is live. */
const terms = ({ asked, h }: Pick<WordsInput, "asked" | "h">) => {
	const { offer, hand } = asked
	const { give, receive } = offer.terms
	const { most, units } = layoutOf(offer.terms)
	const reasons = refusal(asked)

	return h.div
		.key("terms")
		.attr("data-slot", "offer-terms")
		.attr("aria-live", "polite")
		.class(cn("grid justify-items-center gap-2 pt-5 lying:pt-4"))
		.children(
			h.div
				.class(cn("offer-cards flex items-start justify-center gap-4.5 phone:gap-2.5"))
				.style({ "--units": String(units) })
				.children(
					side({ title: "You get", cards: give, hand: Option.none(), most, h }),
					h.span
						.key("swap")
						.class(cn("offer-swap mt-8 grid flex-none place-items-center text-soft"))
						.children(swapSign({ struck: false, h })),
					side({ title: "You give", cards: receive, hand: Option.some(hand), most, h }),
				),
			...(reasons.length > 0
				? [
						h.p
							.attr("data-slot", "lacking")
							// As wide as the cards make the mat, and no wider. It breaks between sentences first.
							.class(cn(note, "w-0 min-w-full text-center *:inline-block"))
							.children(
								...Array.flatMap(reasons, words => [h.span.key(words).children(words), " "]),
							),
					]
				: []),
		)
}

/** The answers this seat may still give. The one it gave is told in words beside them. */
const answers = ({ asked: { turn, busy }, draft, h }: WordsInput) => [
	...turn.accept.pipe(
		Option.filter(() => turn.current.kind !== "accepted"),
		Option.map(attempt =>
			pressable({
				element: h.button
					.key("accept")
					.id("trade-accept")
					.class(button({ tone: "main" })),
				disabled: busy,
				onPress: Message.AttemptedTurn({ attempt }),
			}).children("Accept"),
		),
		Option.toArray,
	),
	...turn.counter.pipe(
		Option.map(() =>
			draft.open(h.button.key("counter").id("trade-counter").class(button())).children("Counter"),
		),
		Option.toArray,
	),
	...(turn.current.kind === "declined"
		? []
		: [
				pressable({
					element: h.button
						.key("decline")
						.ref(TradeClose.at("recipient"))
						.id("trade-close-recipient")
						.class(button({ tone: "quiet" })),
					disabled: busy,
					onPress: Message.AttemptedTurn({ attempt: turn.decline }),
				}).children("Decline"),
			]),
]

type BlocksInput = Pick<WordsInput, "asked" | "name" | "h"> & {
	/** Every other seat at the table. */
	readonly others: ReadonlyArray<SeatId>
}

/** The way out of more offers like this one. Either turns this one down too. */
const blocks = ({ asked: { offer }, name, others, h }: BlocksInput) =>
	h.div
		.key("blocks")
		.class(cn("mt-1.5 flex items-center justify-center gap-1 lying:mt-0.5"))
		.children(
			...Array.map(
				[
					{ id: "offer-block", seats: [offer.from], who: name },
					{ id: "offer-block-all", seats: others, who: "everyone" },
				],
				({ id, seats, who }) =>
					pressable({
						element: h.button
							.key(id)
							.id(id)
							.class(
								cn(
									button({ tone: "quiet", size: "tight" }),
									"text-16 text-soft",
									// A long name gives way to the other button.
									id === "offer-block" ? "min-w-0" : "flex-none",
								),
							),
						disabled: false,
						onPress: Message.BlockedTrades({ seats, blocked: true }),
					}).children(h.span.class(cn("block truncate")).children(`Block ${who}`)),
			),
		)

const band = cva(
	// The pointer goes through to the mat's own edge, which a mouse drags it by.
	"pointer-events-none relative -mx-5.5 flex items-center justify-center gap-2.5 rounded-t-3xl px-5 py-2 text-21 leading-tight font-extrabold select-none phone:sheet-band phone:py-2.5 phone:text-20 lying:py-1.5",
	{
		variants: {
			color: {
				red: "bg-seat-red text-white",
				blue: "bg-seat-blue text-white",
				orange: "bg-seat-orange text-ink",
				// Plain white would not stand out on the mat's paper.
				white: "bg-podium-white text-ink",
			} satisfies { readonly [Color in SeatColor]: string },
		},
	},
)

type HeaderInput = Pick<WordsInput, "h"> & {
	readonly words: string
	readonly color: SeatColor
	readonly picture: Option.Option<string>
	/** How much of the time to answer is left, from 0 to 1, while a clock runs. */
	readonly left: Option.Option<number>
}

/** Who asks, in their paint, and over the mat's upper edge the time there is to answer. */
export const offerHeader = ({ color, words, picture, left, h }: HeaderInput) =>
	h.div
		.key("header")
		.class(band({ color }))
		.children(
			h.span
				// Paper round the mark, which is painted like the band.
				.class(cn("grid flex-none place-items-center rounded-full bg-paper p-1 phone:p-1.25"))
				.children(seatMark({ color, picture, over: false, h })),
			h.p.class(cn("line-clamp-3 max-w-85 text-center text-balance wrap-anywhere")).children(words),
			...left.pipe(
				Option.map(left =>
					h.span
						.key("clock")
						.attr("data-slot", "offer-clock")
						// The timer by the dice says it in words.
						.attr("aria-hidden", "true")
						.class(cn("absolute inset-x-0 top-full h-1.5 overflow-hidden bg-groove"))
						.children(
							h.span
								.class(
									cn(
										"block size-full origin-left bg-ink transition-transform duration-250 ease-linear",
									),
								)
								.style({ transform: `scaleX(${left.toFixed(3)})` }),
						),
				),
				Option.toArray,
			),
		)

/** What this seat answered. */
const ownAnswer = ({ turn: { current } }: Asked, name: string, h: Html.H<Message>) => {
	switch (current.kind) {
		case "pending":
			return []
		case "accepted":
			return [`You accepted. ${name} has the last word.`]
		case "declined":
			return ["You declined"]
		case "countered":
			return [
				"You countered: your ",
				cardRow(h, current.terms.receive),
				" for ",
				cardRow(h, current.terms.give),
			]
	}
}

/** The answer given, on a slip that leaves the board in sight. It can still be changed. */
const answered = (input: WordsInput) => {
	const { asked, name, h } = input

	return [
		h.div
			.key("answered")
			.class(cn("grid gap-1 phone:justify-items-center"))
			.children(
				h.p
					.attr("data-slot", "trade-status")
					.class(
						cn(slipLine, "min-h-0 font-bold wrap-anywhere phone:justify-center phone:text-center"),
					)
					.children(...ownAnswer(asked, name, h)),
				h.p.class(cn(slipLine, "text-16 text-soft phone:justify-center")).children(
					// Where the line is too short, it breaks before "for".
					h.span
						.class(cn("inline-flex items-center gap-1.75"))
						.children("Their offer: ", cardRow(h, asked.offer.terms.give)),
					h.span
						.class(cn("inline-flex items-center gap-1.75"))
						.children(" for ", cardRow(h, asked.offer.terms.receive)),
				),
			),
		h.div
			.key("answers")
			.class(cn("flex flex-none items-center gap-2 phone:mt-2 phone:*:flex-1"))
			.children(...answers(input)),
	]
}

const surface = cva(cn("mat-width w-max text-ink phone:sheet"), {
	variants: {
		asks: {
			// It clears the cards that rise out of the hand under it.
			true: "rounded-3xl bg-paper px-5.5 pb-5 shadow-mat not-phone:mb-4 not-phone:animate-deal",
			false: cn(paper, "flex items-center gap-5 py-2.5 pr-3 pl-5 phone:block"),
		},
		/** Whose side of the table it comes from. */
		place: { west: "from-west", north: "from-north", east: "from-east" },
	},
})

type OfferMatInput = {
	readonly screen: Screen
	readonly view: PlayerView
	/** The player who may offer, and where they sit. */
	readonly from: SeatId
	readonly place: Exclude<Place, "mine">
	readonly draft: Draft
	/** Whether something else this seat opened lies in its place. */
	readonly aside: boolean
	readonly h: Html.H<Message>
}

/**
 * An offer to this seat, laid over its hand by the player who made it. Once it is answered it
 * shrinks to a slip, so that the board is in sight again.
 */
export const offerMat = ({
	screen: { people, clocks, turnSeconds, busy },
	view,
	from,
	place,
	draft,
	aside,
	h,
}: OfferMatInput) => {
	const name = people.shortNames(from)

	const isFrom =
		view.turn.kind === "responding" && Option.exists(offerOf(view), offer => offer.from === from)

	// The countdown holds the mat, so that a mat put aside for a counter comes back with the time that is left.
	return Countdown(h, {
		key: `offer-${from}`,
		props: { clocks: isFrom ? clocks : [], turnSeconds },
		view: ({ left }) =>
			Prompt(h, {
				key: "prompt",
				props: {
					id: `offer-${from}`,
					asks: isFrom && !aside,
					view,
					busy,
					swipeable: questionOf(view),
				},
				onEmit: {
					SwipedAway: () =>
						// An answer already given stands, and the swipe only clears the slip away.
						view.turn.kind === "responding" && view.turn.current.kind === "pending"
							? Message.AttemptedTurn({ attempt: view.turn.decline })
							: // oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
								undefined,
				},
				view: sheet => {
					const shown = Option.flatMap(sheet.asked, askedOf)
					const asks = Option.exists(shown, ({ turn }) => turn.current.kind === "pending")

					return sheetView({
						sheet,
						surface: h.div
							.attr("data-slot", "trade-slip")
							.attr("data-asks", String(asks))
							.attr("aria-label", `${people.names(from)}'s offer`)
							.class(surface({ asks, place })),
						h,
						children: Option.match(shown, {
							onNone: () => [],
							onSome: asked => {
								const input = { asked, name, draft, h }

								return asks
									? [
											offerHeader({
												color: people.color(from),
												words: `${name} wants to trade`,
												picture: people.picture(from),
												left,
												h,
											}),
											terms({ asked, h }),
											h.p
												.key("status")
												.attr("data-slot", "trade-status")
												.class(cn("sr-only"))
												.children("Waiting"),
											h.div
												.key("answers")
												.class(cn(matActions, "flex-nowrap phone:*:flex-1"))
												.children(...answers(input)),
											blocks({ asked, name, others: othersOf(view), h }),
										]
									: answered(input)
							},
						}),
					})
				},
			}),
	})
}
