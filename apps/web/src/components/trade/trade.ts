import type { CardVector, PlayerTurn, PlayerView, SeatId, TradeOffer } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { Message } from "../../app/message"
import { TradeAnswer, TradeClose } from "../../app/refs"
import { cn } from "../../lib/cn"
import { formatCards, formatCount, type Names } from "../../lib/wording"
import { glyph } from "../ui/glyph"
import { pressable, unavailable } from "../ui/pressable"
import { type Div, Prompt, sheetView } from "../ui/sheet"
import { stepper, stepRow } from "../ui/stepper"
import {
	button,
	cardFace,
	cardRow,
	focusRing,
	held,
	mat,
	matActions,
	matTitle,
	note,
	paper,
} from "../ui/styles"
import { type TradeDraft } from "./trade-draft"

/** The trade draft's parts, as the table draws them. */
export type Draft = Parameters<Parameters<typeof TradeDraft>[1]["view"]>[0]

const sides = [
	{ side: "give", title: "You give" },
	{ side: "receive", title: "You get" },
] as const

const idPart = { give: "give", receive: "get" } as const

type TradeMatInput = {
	readonly draft: Draft
	/** Whether a card this seat opened lies in its place. */
	readonly aside: boolean
	readonly h: Html.H<Message>
}

/** The terms on the mat, and what the table was when they were put together. */
type Drawn = Option.Option.Value<Draft["drawn"]>

type TradeDrawnInput = {
	readonly draft: Draft
	readonly drawn: Drawn
	readonly h: Html.H<Message>
}

type TradeSideInput = TradeDrawnInput & (typeof sides)[number]

const tradeSide = ({
	side,
	title,
	draft,
	drawn: {
		on: { hand, rates },
		terms,
	},
	h,
}: TradeSideInput) =>
	h.div
		.key(side)
		.attr("role", "group")
		.attr("aria-label", title)
		.class(cn("phone:w-full"))
		.children(
			h.p.class(cn(matTitle, "phone:mb-3 lying:mb-2.5")).children(title),
			h.div.class(stepRow).children(
				...Array.map(
					// You give only what you hold, so your side lists only that.
					Array.filter(Resource.literals, resource => side === "receive" || hand[resource] > 0),
					resource => {
						const id = `trade-${idPart[side]}-${resource}`

						const count = terms[side][resource]

						const rate =
							side === "give"
								? Option.match(rates, {
										onNone: () => "",
										onSome: rates => `${rates[resource]}:1`,
									})
								: ""

						return stepper({
							steppers: draft.steppers[side],
							resource,
							ids: { add: id, less: `${id}-less` },
							note: rate,
							left: side === "give" ? hand[resource] - count : 0,
							h,
						})
					},
				),
			),
		)

/** Buttons that share the width of a phone's sheet. */
const inSheet = cn("phone:flex-1 phone:px-2 phone:text-16")

const tradeWords = ({ draft, drawn, h }: TradeDrawnInput) => {
	const { rates, proposal, counter } = drawn.on

	return [
		h.div
			.class(
				cn("flex items-start justify-center gap-6 phone:flex-col phone:items-center phone:gap-0"),
			)
			.children(...Array.map(sides, side => tradeSide({ ...side, draft, drawn, h }))),
		...rates.pipe(
			Option.map(() =>
				h.p
					.id("bank-offer")
					.attr("aria-live", "polite")
					.class(cn(note, "text-center phone:text-15"))
					.children(
						Option.match(draft.bankOffer, {
							onNone: () => "The bank takes full sets, which can be mixed.",
							onSome: cards => `The bank gives ${formatCount("card")(cards)} for these.`,
						}),
					),
			),
			Option.toArray,
		),
		h.div.class(matActions).children(
			...Option.match(counter, {
				onSome: () => [
					draft
						.send(h.button.id("trade-send-counter").class(button({ tone: "main" })))
						.children("Send counter"),
				],
				onNone: () => [
					...proposal.pipe(
						Option.map(() =>
							draft
								.send(h.button.id("trade-offer").class(cn(button({ tone: "main" }), inSheet)))
								.children("Offer to everyone"),
						),
						Option.toArray,
					),
					...rates.pipe(
						Option.map(() =>
							draft
								.bank(h.button.id("trade-bank").class(cn(button(), inSheet)))
								.children("Trade with the bank"),
						),
						Option.toArray,
					),
				],
			}),
			draft.sheet
				.close(
					h.button
						.id("trade-cancel")
						// The corner of a phone's sheet, so the ways to trade fit on one line.
						.class(
							cn(
								button({ tone: "quiet", size: "tight" }),
								"phone:absolute phone:top-0 phone:right-1.5 phone:min-h-10",
							),
						),
				)
				.children("Never mind"),
		),
	]
}

/**
 * The one mat every trade is made on, with the bank, the ports and the table.
 * A press on a card adds one and its minus takes one back. One button per way
 * to send the trade follows.
 */
export const tradeMat = ({ draft, aside, h }: TradeMatInput) =>
	sheetView({
		sheet: draft.sheet,
		frame: Option.none(),
		surface: h.div.attr("aria-label", "Trade").class(cn(mat, focusRing, aside && "hidden")),
		children: Option.match(draft.drawn, {
			onNone: () => [],
			onSome: drawn => tradeWords({ draft, drawn, h }),
		}),
		h,
	})

const slipLine = cn("flex min-h-10.5 flex-wrap items-center gap-1.75")

type TurnOf<Kind extends PlayerTurn["kind"]> = Extract<PlayerTurn, { kind: Kind }>

/** The offer open on the table, if there is one. */
export const offerOf = ({ phase }: PlayerView) =>
	phase.kind === "actions" ? phase.offer : Option.none()

/** What tells the open offer from the next one, for the sheet that a swipe puts away. */
const questionOf = (view: PlayerView) =>
	Option.map(offerOf(view), ({ openedRevision }) => String(openedRevision))

type OwnOfferInput = {
	readonly view: PlayerView
	readonly busy: boolean
	/** Whether something else this seat opened lies in its place. */
	readonly aside: boolean
	readonly h: Html.H<Message>
}

/** This seat's own offer while it lies on the table. The answers come from the others' places. */
export const ownOffer = ({ view, busy, aside, h }: OwnOfferInput) =>
	Prompt(h, {
		key: "own-offer",
		props: {
			id: "own-offer",
			asks: view.turn.kind === "offering" && !aside,
			view,
			busy,
			swipeable: questionOf(view),
		},
		onEmit: {
			SwipedAway: () =>
				view.turn.kind === "offering"
					? Message.AttemptedTurn({ attempt: view.turn.close })
					: // oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
						undefined,
		},
		view: sheet =>
			sheetView({
				sheet,
				frame: Option.none(),
				surface: h.div
					.attr("data-slot", "own-offer")
					.attr("aria-label", "Your offer")
					.class(
						cn(
							paper,
							"flex items-center not-phone:animate-slip gap-2 py-2 pr-2 pl-4.5 phone:sheet phone:justify-center",
						),
					),
				h,
				children: sheet.asked.pipe(
					Option.flatMap(({ view, busy }) =>
						Option.map(offerOf(view), ({ terms }) => ({ terms, turn: view.turn, busy })),
					),
					Option.match({
						onNone: () => [],
						onSome: ({ terms, turn, busy }) =>
							turn.kind === "offering"
								? [
										h.p
											.class(slipLine)
											.children(
												"You offer ",
												cardRow(h, terms.give),
												" for ",
												cardRow(h, terms.receive),
											),
										pressable({
											element: h.button
												.ref(TradeClose.at("proposer"))
												.id("trade-close-proposer")
												.class(button({ tone: "quiet", size: "tight" })),
											disabled: busy,
											onPress: Message.AttemptedTurn({ attempt: turn.close }),
										}).children("Take it back"),
									]
								: [],
					}),
				),
			}),
	})

type AnswerInput = {
	readonly entry: TradeOffer["responses"][number]
	readonly turn: TurnOf<"offering">
	readonly names: Names
	readonly draft: Draft
	readonly busy: boolean
	readonly h: Html.H<Message>
}

/** One player's answer to this seat's offer, said from their side of the table. */
export const answerBubble = ({
	entry: { seat, response },
	turn,
	names,
	draft,
	busy,
	h,
}: AnswerInput) => {
	const name = names(seat)
	const confirmation = Array.findFirst(turn.confirmations, ({ partner }) => partner === seat)

	const accept = h.button
		.id(`trade-confirm-${seat}`)
		.class(
			cn(
				button({ tone: "main", size: "tight" }),
				"phone:px-2 phone:text-15 phone:wrap-anywhere phone:whitespace-normal",
			),
		)
		.children(`Trade with ${name}`)

	const deal = Option.match(confirmation, {
		onNone: () => [unavailable(accept), h.p.class(note).children("You don't have those cards.")],
		onSome: attempt => [
			pressable({
				element: accept,
				disabled: busy,
				onPress: Message.AttemptedTurn({ attempt }),
			}),
		],
	})

	const says = () => {
		switch (response.kind) {
			case "pending":
				return [
					h.p.class(cn("sr-only")).children(`${name} is thinking`),
					h.span
						.attr("aria-hidden", "true")
						.class(cn("flex gap-1.25 px-0.5 py-1.25"))
						.children(
							...Array.makeBy(3, index =>
								h.i.key(String(index)).class(cn("size-2 animate-think rounded-full bg-ink")),
							),
						),
				]
			case "declined":
				return [h.p.children("No thanks")]
			case "accepted":
				return [h.p.class(cn("font-bold")).children("Deal!"), ...deal]
			case "countered":
				return [
					h.p
						.class(slipLine)
						.children(
							"I give ",
							cardRow(h, response.terms.receive),
							" for ",
							cardRow(h, response.terms.give),
						),
					...deal,
					...turn.replace.pipe(
						Option.map(() =>
							draft
								.openWith(
									h.button
										.id(`trade-counter-${seat}`)
										.class(button({ tone: "quiet", size: "tight" })),
									seat,
									response.terms,
								)
								.children("Counter"),
						),
						Option.toArray,
					),
				]
		}
	}

	return h.div
		.ref(TradeAnswer.at(seat))
		.attr("data-slot", "trade-response")
		.attr("role", "group")
		.attr("aria-label", `${name}'s answer`)
		.attr("tabindex", String(-1))
		.class(
			cn(
				paper,
				focusRing,
				"grid w-max max-w-75 justify-items-start gap-2 px-4 pt-3 pb-4 text-18 phone:w-auto phone:justify-items-center phone:px-2.5 phone:pt-2.5 phone:pb-3.5 phone:text-16",
			),
		)
		.children(...says())
}

type OfferSlipInput = {
	readonly offer: TradeOffer
	readonly names: Names
	readonly turn: TurnOf<"responding">
	readonly hand: CardVector
	readonly draft: Draft
	readonly busy: boolean
	readonly h: Html.H<Message>
}

const ownAnswer = ({ offer, names, turn: { current }, h }: OfferSlipInput) => {
	switch (current.kind) {
		case "pending":
			return h.p
				.key("status")
				.attr("data-slot", "trade-status")
				.class(cn("sr-only"))
				.children("Waiting")
		case "accepted":
			return h.p
				.key("status")
				.attr("data-slot", "trade-status")
				.class(note)
				.children(`You accepted. ${names(offer.from)} has the last word.`)
		case "declined":
			return h.p
				.key("status")
				.attr("data-slot", "trade-status")
				.class(note)
				.children("You declined")
		case "countered":
			return h.p
				.key("status")
				.attr("data-slot", "trade-status")
				.class(slipLine)
				.children(
					"You countered: your ",
					cardRow(h, current.terms.receive),
					" for ",
					cardRow(h, current.terms.give),
				)
	}
}

const offerWords = (input: OfferSlipInput) => {
	const { offer, names, turn, hand, draft, busy, h } = input

	return [
		h.div
			.attr("aria-live", "polite")
			.class(cn("phone:flex phone:flex-wrap phone:justify-center phone:gap-x-1.75"))
			.children(
				h.p
					.class(slipLine)
					.children(
						h.strong.children(names(offer.from)),
						" gives you ",
						cardRow(h, offer.terms.give),
					),
				h.p.class(slipLine).children("for your ", cardRow(h, offer.terms.receive)),
			),
		h.div.class(cn("phone:text-center phone:*:justify-center")).children(ownAnswer(input)),
		...(Option.isNone(turn.accept)
			? [
					h.p
						.class(cn(note, "phone:text-center"))
						.children(
							Option.exists(turn.rejection, ({ kind }) => kind === "unaffordable")
								? "You don't have those cards."
								: "You cannot accept this offer.",
						),
				]
			: []),
		// The slip covers the hand there, and the answer depends on it.
		...(held(hand).length > 0
			? [
					h.p
						.attr("data-slot", "slip-hand")
						.class(cn(slipLine, "hidden min-h-8 justify-center text-16 low:flex"))
						.children(
							h.span.class(cn("sr-only")).children(`You have ${formatCards(hand)}`),
							h.span.attr("aria-hidden", "true").children("You have"),
							...Array.map(held(hand), resource =>
								h.span
									.key(resource)
									.attr("aria-hidden", "true")
									.class(cn("inline-flex items-center gap-1 font-extrabold tabular-nums"))
									.children(
										h.span
											.class(
												cn(
													cardFace({ resource }),
													"grid aspect-card h-7.5 place-items-center rounded p-px",
												),
											)
											.children(glyph(h, resource)),
										String(hand[resource]),
									),
							),
						),
				]
			: []),
		h.div.class(cn("mt-3 flex items-center gap-2 low:mt-2 phone:*:flex-1")).children(
			...turn.accept.pipe(
				Option.map(attempt =>
					pressable({
						element: h.button.id("trade-accept").class(button({ tone: "main", size: "tight" })),
						disabled: busy || turn.current.kind === "accepted",
						onPress: Message.AttemptedTurn({ attempt }),
					}).children(turn.current.kind === "accepted" ? "Accepted" : "Accept"),
				),
				Option.toArray,
			),
			...turn.counter.pipe(
				Option.map(() =>
					draft
						.open(h.button.id("trade-counter").class(button({ size: "tight" })))
						.children("Counter"),
				),
				Option.toArray,
			),
			pressable({
				element: h.button
					.ref(TradeClose.at("recipient"))
					.id("trade-close-recipient")
					.class(button({ tone: "quiet", size: "tight" })),
				disabled: busy || turn.current.kind === "declined",
				onPress: Message.AttemptedTurn({ attempt: turn.decline }),
			}).children("Decline"),
		),
	]
}

type OfferPromptInput = {
	readonly view: PlayerView
	/** The player whose place this is. */
	readonly from: SeatId
	readonly names: Names
	readonly draft: Draft
	readonly busy: boolean
	/** The bubble at that player's place. A phone brings the slip down to the thumbs instead. */
	readonly bubble: Div
	readonly h: Html.H<Message>
}

/** Whether the offer on the table is `from`'s, and this seat has yet to put its own trade over it. */
export const isOffering = ({
	view,
	from,
	draft,
}: Pick<OfferPromptInput, "view" | "from" | "draft">) =>
	view.turn.kind === "responding" &&
	Option.exists(offerOf(view), offer => offer.from === from) &&
	// The trade mat holds the same cards, so the slip makes room for it.
	Option.isNone(draft.terms)

/** An offer to this seat, on a slip pushed over from the player who made it. */
export const offerSlip = ({ view, from, names, draft, busy, bubble, h }: OfferPromptInput) =>
	Prompt(h, {
		key: `offer-${from}`,
		props: {
			id: `offer-${from}`,
			asks: isOffering({ view, from, draft }),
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
		view: sheet =>
			sheetView({
				sheet,
				frame: Option.some(bubble),
				surface: h.div
					.attr("data-slot", "trade-slip")
					.attr("aria-label", `${names(from)}'s offer`)
					.class(cn(paper, "w-max max-w-85 px-4 pt-3 pb-4.5 phone:sheet")),
				h,
				children: sheet.asked.pipe(
					Option.flatMap(({ view, busy }) =>
						Option.map(offerOf(view), offer => ({ view, busy, offer })),
					),
					Option.match({
						onNone: () => [],
						onSome: ({ view: { turn, own }, busy, offer }) =>
							turn.kind === "responding"
								? offerWords({ offer, names, turn, hand: own.hand, draft, busy, h })
								: [],
					}),
				),
			}),
	})
