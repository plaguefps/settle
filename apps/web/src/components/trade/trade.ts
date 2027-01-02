import type { Message } from "../../app/message"
import type { PlayerView } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { cn } from "../../lib/cn"
import { formatCount } from "../../lib/wording"
import { sheetView } from "../ui/sheet"
import { stepper, stepRow } from "../ui/stepper"
import { button, focusRing, mat, matActions, note } from "../ui/styles"
import { lane, laneHeading, pickedRing, type Way, ways, wayTitles } from "./deal"
import { type TradeDraft } from "./trade-draft"

/** The trade draft's parts, as the table draws them. */
export type Draft = Parameters<Parameters<typeof TradeDraft>[1]["view"]>[0]

/** The side of the terms that each way fills. */
const sideOf = { get: "receive", give: "give" } as const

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

type TradeLaneInput = TradeDrawnInput & { readonly way: Way }

/** Keeps a resource's column where the hand has none of it, so that the lanes line up. */
const noneHeld = (h: Html.H<Message>, resource: Resource) =>
	h.span
		.key(resource)
		.attr("aria-hidden", "true")
		.class(cn("grid w-13.5 justify-items-center phone:w-16 phone:min-w-0"))
		.children(
			h.span.class(
				cn(
					"aspect-card h-18 rounded-xl border-2 border-dashed border-ink/20 phone:h-16.5 lying:h-12.5",
				),
			),
		)

const tradeLane = ({
	way,
	draft,
	drawn: {
		on: { hand, rates },
		terms,
	},
	h,
}: TradeLaneInput) => {
	const side = sideOf[way]

	return h.div
		.key(way)
		.attr("role", "group")
		.attr("aria-label", wayTitles[way])
		.class(
			cn(
				lane({ way }),
				"flex items-center gap-3 pt-3 pb-1 phone:flex-col phone:gap-2 phone:px-2 phone:pt-2 phone:pb-0 lying:flex-row lying:gap-1",
			),
		)
		.children(
			laneHeading({ way, layout: "above", h }),
			h.div
				.class(
					cn(stepRow, "min-w-0 flex-1 justify-around phone:w-full phone:flex-none lying:flex-1"),
				)
				.children(
					...Array.map(Resource.literals, resource => {
						// You give only what you hold.
						if (way === "give" && hand[resource] === 0) return noneHeld(h, resource)

						const id = `trade-${way}-${resource}`

						const rate =
							way === "give"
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
							left: way === "give" ? hand[resource] - terms.give[resource] : 0,
							picked: pickedRing[way],
							h,
						})
					}),
				),
		)
}

/** Buttons that share the width of a phone's sheet. */
const inSheet = cn("phone:flex-1 phone:px-2 phone:text-16")

const tradeWords = ({ draft, drawn, h }: TradeDrawnInput) => {
	const { rates, proposal, counter } = drawn.on

	return [
		// On a phone it shares its line with the way out.
		h.p
			.key("title")
			.class(cn("hidden pb-2.5 pl-2 text-18 leading-6 font-bold phone:block lying:pb-1.5"))
			.children(Option.isSome(counter) ? "Your counter" : "Your trade"),
		h.div
			.key("lanes")
			.class(cn("grid grid-cols-1 gap-2 lying:gap-1.5"))
			.children(...Array.map(ways, way => tradeLane({ way, draft, drawn, h }))),
		...rates.pipe(
			Option.map(() =>
				h.p
					.id("bank-offer")
					.attr("aria-live", "polite")
					.class(cn(note, "mt-2.5 text-center phone:text-15 lying:mt-1"))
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
