import type { CardVector, PlayerTurn, TradeOffer } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { Message } from "../app/message"
import { TradeClose } from "../app/refs"
import { formatCards, formatCount } from "../app/wording"
import { cn } from "../cn"
import { action, resourceCard, tightRing } from "./styles"
import { type TradeDraft } from "./trade-draft"

/** The draft's parts, as the action panel draws them. */
type Draft = Parameters<Parameters<typeof TradeDraft>[1]["view"]>[0]

const panelTitle = cn("text-15 font-semibold")

const sides = [
	{ side: "give", title: "You give" },
	{ side: "receive", title: "You get" },
] as const

const idPart = { give: "give", receive: "get" } as const

/**
 * The one trade builder, for the bank, ports and players. A press on a
 * resource adds a card and its minus takes one back. One button per way to
 * send the trade follows.
 */
export const tradeBuilder = ({
	draft,
	hand,
	rates,
	proposals,
	counter,
	h,
}: {
	readonly draft: Draft
	readonly hand: CardVector
	readonly h: Html.H<Message>
} & Pick<Parameters<typeof TradeDraft>[1]["props"], "rates" | "proposals" | "counter">) =>
	draft
		.builder(
			h.div
				.id("trade-builder")
				.attr("role", "group")
				.attr("aria-label", "Trade")
				.class(cn(tightRing, "grid gap-2.5 rounded-md")),
		)
		.children(
			...Array.map(sides, ({ side, title }) =>
				h.div
					.attr("role", "group")
					.attr("aria-label", title)
					.children(
						h.p.class(cn(panelTitle, "mb-1")).children(title),
						h.div.class(cn("grid grid-cols-5 gap-1")).children(
							...Array.map(Resource.literals, resource => {
								const count = Option.match(draft.terms, {
									onNone: () => 0,
									onSome: terms => terms[side][resource],
								})

								return h.div
									.key(resource)
									.class(cn("grid gap-1"))
									.children(
										draft
											.add(
												h.button
													.id(`trade-${idPart[side]}-${resource}`)
													.attr("type", "button")
													.class(resourceCard({ resource, pressable: true })),
												side,
												resource,
											)
											.children(
												h.span.children(resource),
												h.span
													.class(cn("text-15 font-bold tabular-nums"))
													.children(side === "give" ? `${count}/${hand[resource]}` : String(count)),
											),
										...(side === "give"
											? rates.pipe(
													Option.map(rates =>
														h.span
															.class(cn("text-center text-11 text-muted-strong"))
															.attr(
																"title",
																`The bank takes ${rates[resource]} ${resource} for 1 card`,
															)
															.children(`${rates[resource]} for 1`),
													),
													Option.toArray,
												)
											: []),
										count === 0
											? h.span.class(cn("h-9"))
											: draft
													.remove(
														h.button
															.id(`trade-${idPart[side]}-${resource}-less`)
															.attr("type", "button")
															.attr("aria-label", `One ${resource} less`)
															.class(
																cn(
																	tightRing,
																	"h-9 cursor-pointer rounded-md border border-line-strong bg-white text-17 font-bold",
																),
															),
														side,
														resource,
													)
													.children("−"),
									)
							}),
						),
					),
			),
			...rates.pipe(
				Option.map(() =>
					h.p
						.id("bank-offer")
						.attr("aria-live", "polite")
						.class(cn("text-13 text-muted-strong"))
						.children(
							Option.match(draft.bankOffer, {
								onNone: () => "Give full sets to trade with the bank. Sets can be mixed.",
								onSome: cards => `The bank gives ${formatCount("card")(cards)} for these.`,
							}),
						),
				),
				Option.toArray,
			),
			...Option.match(counter, {
				onSome: ({ to }) => [
					draft
						.send(
							h.button
								.id(`trade-to-${to}`)
								.attr("type", "button")
								.class(action({ tone: "primary" })),
							to,
						)
						.children(`Offer this to Seat ${to}`),
				],
				onNone: () => [
					...rates.pipe(
						Option.map(() =>
							draft
								.bank(h.button.id("trade-bank").attr("type", "button").class(action()))
								.children("Trade with the bank"),
						),
						Option.toArray,
					),
					...Array.map(proposals, ({ to }) =>
						draft
							.send(
								h.button.key(to).id(`trade-to-${to}`).attr("type", "button").class(action()),
								to,
							)
							.children(`Offer to Seat ${to}`),
					),
				],
			}),
			draft
				.cancel(h.button.id("trade-cancel").attr("type", "button").class(action()))
				.children("Cancel"),
		)

/** An offer to this seat, with its answers, or this seat's own offer while it waits. */
export const offerPanel = ({
	offer,
	turn,
	draft,
	busy,
	h,
}: {
	readonly offer: TradeOffer
	readonly turn: Extract<PlayerTurn, { kind: "responding" | "offering" }>
	readonly draft: Draft
	readonly busy: boolean
	readonly h: Html.H<Message>
}) =>
	turn.kind === "offering"
		? h.div.class(cn("grid gap-2")).children(
				h.p.children(
					`You offered Seat ${offer.to} ${formatCards(offer.terms.give)} for ${formatCards(offer.terms.receive)}. Waiting for an answer.`,
				),
				h.button
					.ref(TradeClose.at("proposer"))
					.id("trade-close-proposer")
					.attr("type", "button")
					.class(action())
					.disabled(busy)
					.on("click", Message.AttemptedTurn({ attempt: turn.close }))
					.children("Cancel offer"),
			)
		: h.div.class(cn("grid gap-2 rounded-md border-2 border-warning bg-white p-3")).children(
				h.p
					.attr("aria-live", "polite")
					.class(panelTitle)
					.children(
						`Seat ${offer.from} gives you ${formatCards(offer.terms.give)} for your ${formatCards(offer.terms.receive)}`,
					),
				...Option.match(turn.accept, {
					onNone: () => [
						h.p.class(cn("text-13 text-muted-strong")).children("You do not have those cards."),
					],
					onSome: attempt => [
						h.button
							.id("trade-accept")
							.attr("type", "button")
							.class(action({ tone: "primary" }))
							.disabled(busy)
							.on("click", Message.AttemptedTurn({ attempt }))
							.children("Accept"),
					],
				}),
				...turn.counter.pipe(
					Option.map(() =>
						draft
							.open(h.button.id("trade-counter").attr("type", "button").class(action()))
							.children("Counter"),
					),
					Option.toArray,
				),
				h.button
					.ref(TradeClose.at("recipient"))
					.id("trade-close-recipient")
					.attr("type", "button")
					.class(action())
					.disabled(busy)
					.on("click", Message.AttemptedTurn({ attempt: turn.close }))
					.children("Decline"),
			)
