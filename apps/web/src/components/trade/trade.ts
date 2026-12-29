import type { PlayerTurn, PlayerView, TradeOffer } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { Message } from "../../app/message"
import { TradeAnswer, TradeClose } from "../../app/refs"
import { cn } from "../../lib/cn"
import { formatCount, type Names } from "../../lib/wording"
import { pressable, unavailable } from "../ui/pressable"
import { Prompt, sheetView } from "../ui/sheet"
import { stepper, stepRow } from "../ui/stepper"
import {
	button,
	cardRow,
	focusRing,
	mat,
	matActions,
	matTitle,
	note,
	paper,
	slipLine,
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
		surface: h.div.attr("aria-label", "Trade").class(cn(mat, focusRing, aside && "hidden")),
		children: Option.match(draft.drawn, {
			onNone: () => [],
			onSome: drawn => tradeWords({ draft, drawn, h }),
		}),
		h,
	})

type TurnOf<Kind extends PlayerTurn["kind"]> = Extract<PlayerTurn, { kind: Kind }>

/** The offer open on the table, if there is one. */
export const offerOf = ({ phase }: PlayerView) =>
	phase.kind === "actions" ? phase.offer : Option.none()

/** What tells the open offer from the next one, for the sheet that a swipe puts away. */
export const questionOf = (view: PlayerView) =>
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
				surface: h.div
					.attr("data-slot", "own-offer")
					.attr("aria-label", "Your offer")
					.class(
						cn(
							paper,
							slipLine,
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
				slipLine,
				focusRing,
				"grid w-max max-w-75 justify-items-start gap-2 px-4 pt-3 pb-4 text-18 phone:w-auto phone:justify-items-center phone:px-2.5 phone:pt-2.5 phone:pb-3.5 phone:text-16",
			),
		)
		.children(...says())
}
