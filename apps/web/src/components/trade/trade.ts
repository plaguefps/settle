import type { Message } from "../../app/message"
import type { PlayerView } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { cn } from "../../lib/cn"
import { formatCount } from "../../lib/wording"
import { sheetView } from "../ui/sheet"
import { stepper, stepRow } from "../ui/stepper"
import { button, focusRing, mat, matActions, matTitle, note } from "../ui/styles"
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

/** The offer open on the table, if there is one. */
export const offerOf = ({ phase }: PlayerView) =>
	phase.kind === "actions" ? phase.offer : Option.none()

/** What tells the open offer from the next one, for the sheet that a swipe puts away. */
export const questionOf = (view: PlayerView) =>
	Option.map(offerOf(view), ({ openedRevision }) => String(openedRevision))
