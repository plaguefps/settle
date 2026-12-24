import type { CardVector, PlayerTurn, TradeOffer } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { Message } from "../../app/message"
import { TradeAnswer, TradeClose } from "../../app/refs"
import { cn } from "../../lib/cn"
import { formatCards, formatCount, seatName } from "../../lib/wording"
import { glyph } from "../ui/glyph"
import { addClass, addFace, lessClass, stepper, stepperClass, stepRow } from "../ui/stepper"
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
	readonly hand: CardVector
	readonly h: Html.H<Message>
} & Pick<Parameters<typeof TradeDraft>[1]["props"], "rates" | "proposal" | "counter">

type TradeSideInput = Pick<TradeMatInput, "draft" | "hand" | "rates" | "h"> & (typeof sides)[number]

const tradeSide = ({ side, title, draft, hand, rates, h }: TradeSideInput) =>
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

						const count = Option.match(draft.terms, {
							onNone: () => 0,
							onSome: terms => terms[side][resource],
						})

						const rate =
							side === "give"
								? Option.match(rates, {
										onNone: () => "",
										onSome: rates => `${rates[resource]}:1`,
									})
								: ""

						return draft.kind(h.div.key(resource).class(stepperClass), side, resource).children(
							...stepper({
								count,
								add: draft
									.add(
										h.button.id(id).attr("type", "button").class(addClass({ resource, count })),
										side,
										resource,
									)
									.children(
										...addFace({
											resource,
											note: rate,
											left: side === "give" ? hand[resource] - count : 0,
											h,
										}),
									),
								less: draft
									.remove(
										h.button
											.id(`${id}-less`)
											.attr("type", "button")
											.attr("aria-label", `One ${resource} less`)
											.class(lessClass),
										side,
										resource,
									)
									.children("−"),
								h,
							}),
						)
					},
				),
			),
		)

/** Buttons that share the width of a phone's sheet. */
const inSheet = cn("phone:flex-1 phone:px-2 phone:text-16")

/**
 * The one mat every trade is made on, with the bank, the ports and the table.
 * A press on a card adds one and its minus takes one back. One button per way
 * to send the trade follows.
 */
export const tradeMat = ({ draft, hand, rates, proposal, counter, h }: TradeMatInput) =>
	draft
		.builder(
			h.div
				.key("trade")
				.id("trade-builder")
				.attr("data-sheet", "")
				.attr("role", "group")
				.attr("aria-label", "Trade")
				.class(cn(mat, focusRing, "animate-slip")),
		)
		.children(
			h.div
				.class(
					cn("flex items-start justify-center gap-6 phone:flex-col phone:items-center phone:gap-0"),
				)
				.children(...Array.map(sides, side => tradeSide({ ...side, draft, hand, rates, h }))),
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
							.send(
								h.button
									.id("trade-send-counter")
									.attr("type", "button")
									.class(button({ tone: "main" })),
							)
							.children("Send counter"),
					],
					onNone: () => [
						...proposal.pipe(
							Option.map(() =>
								draft
									.send(
										h.button
											.id("trade-offer")
											.attr("type", "button")
											.class(cn(button({ tone: "main" }), inSheet)),
									)
									.children("Offer to everyone"),
							),
							Option.toArray,
						),
						...rates.pipe(
							Option.map(() =>
								draft
									.bank(
										h.button.id("trade-bank").attr("type", "button").class(cn(button(), inSheet)),
									)
									.children("Trade with the bank"),
							),
							Option.toArray,
						),
					],
				}),
				draft
					.cancel(
						h.button
							.id("trade-cancel")
							.attr("type", "button")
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
		)

const slipLine = cn("flex min-h-10.5 flex-wrap items-center gap-1.75")

type TurnOf<Kind extends PlayerTurn["kind"]> = Extract<PlayerTurn, { kind: Kind }>

type OwnOfferInput = {
	readonly offer: TradeOffer
	readonly turn: TurnOf<"offering">
	readonly busy: boolean
	readonly h: Html.H<Message>
}

/** This seat's own offer while it lies on the table. The answers come from the others' places. */
export const ownOffer = ({ offer, turn, busy, h }: OwnOfferInput) =>
	h.div
		.key("own-offer")
		.attr("data-slot", "own-offer")
		.attr("data-sheet", "")
		.class(
			cn(
				paper,
				"flex animate-slip items-center gap-2 py-2 pr-2 pl-4.5 phone:sheet phone:justify-center",
			),
		)
		.children(
			h.p
				.class(slipLine)
				.children(
					"You offer ",
					cardRow(h, offer.terms.give),
					" for ",
					cardRow(h, offer.terms.receive),
				),
			h.button
				.ref(TradeClose.at("proposer"))
				.id("trade-close-proposer")
				.attr("type", "button")
				.class(button({ tone: "quiet", size: "tight" }))
				.disabled(busy)
				.on("click", Message.AttemptedTurn({ attempt: turn.close }))
				.children("Take it back"),
		)

type AnswerInput = {
	readonly entry: TradeOffer["responses"][number]
	readonly turn: TurnOf<"offering">
	readonly draft: Draft
	readonly busy: boolean
	readonly h: Html.H<Message>
}

/** One player's answer to this seat's offer, said from their side of the table. */
export const answerBubble = ({ entry: { seat, response }, turn, draft, busy, h }: AnswerInput) => {
	const name = seatName(seat)
	const confirmation = Array.findFirst(turn.confirmations, ({ partner }) => partner === seat)

	const accept = h.button
		.id(`trade-confirm-${seat}`)
		.attr("type", "button")
		.class(
			cn(
				button({ tone: "main", size: "tight" }),
				"phone:px-2 phone:text-15 phone:whitespace-normal",
			),
		)
		.children(`Trade with ${name}`)

	const deal = Option.match(confirmation, {
		onNone: () => [accept.disabled(true), h.p.class(note).children("You don't have those cards.")],
		onSome: attempt => [accept.disabled(busy).on("click", Message.AttemptedTurn({ attempt }))],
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
										.attr("type", "button")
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
	readonly turn: TurnOf<"responding">
	readonly hand: CardVector
	readonly draft: Draft
	readonly busy: boolean
	readonly h: Html.H<Message>
}

const ownAnswer = ({ offer, turn: { current }, h }: OfferSlipInput) => {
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
				.children(`You accepted. ${seatName(offer.from)} has the last word.`)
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

/** An offer to this seat, on a slip pushed over from the player who made it. */
export const offerSlip = (input: OfferSlipInput) => {
	const { offer, turn, hand, draft, busy, h } = input

	return h.div
		.attr("data-slot", "trade-slip")
		.attr("data-sheet", "")
		.attr("role", "group")
		.attr("aria-label", `${seatName(offer.from)}'s offer`)
		.class(cn(paper, "w-max max-w-85 px-4 pt-3 pb-4.5 phone:sheet"))
		.children(
			h.div
				.attr("aria-live", "polite")
				.class(cn("phone:flex phone:flex-wrap phone:justify-center phone:gap-x-1.75"))
				.children(
					h.p
						.class(slipLine)
						.children(
							h.strong.children(seatName(offer.from)),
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
														"grid h-7.5 w-5.5 place-items-center rounded p-px",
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
						h.button
							.id("trade-accept")
							.attr("type", "button")
							.class(button({ tone: "main", size: "tight" }))
							.disabled(busy || turn.current.kind === "accepted")
							.on("click", Message.AttemptedTurn({ attempt }))
							.children(turn.current.kind === "accepted" ? "Accepted" : "Accept"),
					),
					Option.toArray,
				),
				...turn.counter.pipe(
					Option.map(() =>
						draft
							.open(
								h.button
									.id("trade-counter")
									.attr("type", "button")
									.class(button({ size: "tight" })),
							)
							.children("Counter"),
					),
					Option.toArray,
				),
				h.button
					.ref(TradeClose.at("recipient"))
					.id("trade-close-recipient")
					.attr("type", "button")
					.class(button({ tone: "quiet", size: "tight" }))
					.disabled(busy || turn.current.kind === "declined")
					.on("click", Message.AttemptedTurn({ attempt: turn.decline }))
					.children("Decline"),
			),
		)
}
