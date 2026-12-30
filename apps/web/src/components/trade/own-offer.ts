import type { PlayerTurn, PlayerView, TradeOffer } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { Array, Option } from "effect"
import { Message } from "../../app/message"
import { TradeAnswer, TradeClose } from "../../app/refs"
import { type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { seatColors } from "../../lib/wording"
import { Countdown } from "../table/clock"
import { pressable, unavailable } from "../ui/pressable"
import { seatMark } from "../ui/seat-mark"
import { Prompt, sheetView } from "../ui/sheet"
import { button, cardRow, focusRing, matActions, note, slipLine } from "../ui/styles"
import { offerHeader } from "./offer-mat"
import { type Draft, offerOf, questionOf } from "./trade"

type Offering = Extract<PlayerTurn, { kind: "offering" }>

type AnswerInput = {
	readonly entry: TradeOffer["responses"][number]
	readonly turn: Offering
	readonly people: Screen["people"]
	readonly draft: Draft
	readonly busy: boolean
	readonly h: Html.H<Message>
}

/** What a player says to the offer, beside their name. */
const saysOf = ({ entry: { seat, response }, people, h }: AnswerInput) => {
	switch (response.kind) {
		case "pending":
			return [
				h.span.class(cn("sr-only")).children(`${people.names(seat)} is thinking`),
				h.span
					.attr("aria-hidden", "true")
					.class(cn("flex gap-1.25 py-2"))
					.children(
						...Array.makeBy(3, index =>
							h.i.key(String(index)).class(cn("size-2 animate-think rounded-full bg-ink")),
						),
					),
			]
		case "declined":
			return ["No thanks"]
		case "accepted":
			return ["Deal!"]
		case "countered":
			return [
				// Where the line is too short, it breaks before "for".
				h.span
					.class(cn("inline-flex items-center gap-1.75 phone:gap-1"))
					.children("Wants ", cardRow(h, response.terms.give)),
				h.span
					.class(cn("inline-flex items-center gap-1.75 phone:gap-1"))
					.children(" for ", cardRow(h, response.terms.receive)),
			]
	}
}

/** What this seat may do about an answer: take the deal, or counter a counter. */
const actionsOf = ({ entry: { seat, response }, turn, people, draft, busy, h }: AnswerInput) => {
	if (response.kind !== "accepted" && response.kind !== "countered") return []

	const accept = h.button
		.key("confirm")
		.id(`trade-confirm-${seat}`)
		.class(button({ tone: "main", size: "tight" }))
		.children("Trade", h.span.class(cn("sr-only")).children(` with ${people.names(seat)}`))

	return [
		...(response.kind === "countered"
			? turn.replace.pipe(
					Option.map(() =>
						draft
							.openWith(
								h.button
									.key("counter")
									.id(`trade-counter-${seat}`)
									.class(button({ tone: "quiet", size: "tight" })),
								seat,
								response.terms,
							)
							.children("Counter"),
					),
					Option.toArray,
				)
			: []),
		Option.match(
			Array.findFirst(turn.confirmations, ({ partner }) => partner === seat),
			{
				onNone: () => unavailable(accept),
				onSome: attempt =>
					pressable({
						element: accept,
						disabled: busy,
						onPress: Message.AttemptedTurn({ attempt }),
					}),
			},
		),
	]
}

/** One player's answer, on its own line of the mat. A line keeps its height, so no button moves as the others answer. */
const answerRow = (input: AnswerInput) => {
	const {
		entry: { seat, response },
		turn,
		people,
		h,
	} = input

	const name = people.names(seat)

	const isShort =
		response.kind === "countered" &&
		!Array.some(turn.confirmations, ({ partner }) => partner === seat)

	return h.li
		.key(seat)
		.ref(TradeAnswer.at(seat))
		.attr("data-slot", "trade-response")
		.attr("data-answer", response.kind)
		.attr("aria-label", `${name}'s answer`)
		.attr("tabindex", String(-1))
		.class(
			cn(
				focusRing,
				"flex min-h-18 items-center gap-3 py-1 phone:gap-2 lying:min-h-16 lying:py-0",
				response.kind === "declined" && "text-soft",
			),
		)
		.children(
			seatMark({ color: seatColors[seat], picture: people.picture(seat), over: false, h }),
			h.div
				.class(cn("min-w-0 flex-1"))
				.children(
					h.p.class(cn("line-clamp-2 text-17 leading-6 font-bold wrap-anywhere")).children(name),
					h.div
						.class(cn(slipLine, "min-h-0 text-17 phone:gap-1 phone:text-16"))
						.children(...saysOf(input)),
					...(isShort
						? [h.p.key("short").class(note).children("You don't have those cards.")]
						: []),
				),
			h.div
				.key("actions")
				.class(cn("flex flex-none items-center gap-1"))
				.children(...actionsOf(input)),
		)
}

type OwnOfferInput = {
	readonly screen: Screen
	readonly view: PlayerView
	readonly draft: Draft
	/** Whether something else this seat opened lies in its place. */
	readonly aside: boolean
	readonly h: Html.H<Message>
}

/** This seat's own offer while it is open: what it offers, what each of the others says, and the way to close it. */
export const ownOffer = ({
	screen: { people, clocks, turnSeconds, busy },
	view,
	draft,
	aside,
	h,
}: OwnOfferInput) => {
	const { id } = view.own
	const isOffering = view.turn.kind === "offering"

	return Countdown(h, {
		key: "own-offer",
		props: { clocks: isOffering ? clocks : [], turnSeconds },
		view: ({ left }) =>
			Prompt(h, {
				key: "prompt",
				props: {
					id: "own-offer",
					asks: isOffering && !aside,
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
									"mat-width w-105 rounded-3xl bg-paper px-5.5 pb-4 text-ink shadow-mat not-phone:animate-slip phone:sheet",
								),
							),
						h,
						children: sheet.asked.pipe(
							Option.flatMap(({ view, busy }) =>
								Option.map(offerOf(view), offer => ({ offer, turn: view.turn, busy })),
							),
							Option.match({
								onNone: () => [],
								onSome: ({ offer: { terms, responses }, turn, busy }) =>
									turn.kind === "offering"
										? [
												offerHeader({
													from: id,
													words: "Your offer",
													picture: people.picture(id),
													left,
													h,
												}),
												h.p
													.key("terms")
													.class(
														cn(slipLine, "justify-center pt-4 pb-1 text-18 font-bold lying:pt-3"),
													)
													.children(
														"You offer ",
														cardRow(h, terms.give),
														" for ",
														cardRow(h, terms.receive),
													),
												h.ul
													.key("answers")
													.attr("aria-label", "Answers")
													.class(cn("divide-y-2 divide-ink/10"))
													.children(
														...Array.map(responses, entry =>
															answerRow({ entry, turn, people, draft, busy, h }),
														),
													),
												h.div
													.key("close")
													.class(cn(matActions, "mt-1 phone:mt-1"))
													.children(
														pressable({
															element: h.button
																.ref(TradeClose.at("proposer"))
																.id("trade-close-proposer")
																.class(button({ tone: "quiet" })),
															disabled: busy,
															onPress: Message.AttemptedTurn({ attempt: turn.close }),
														}).children("Take it back"),
													),
											]
										: [],
							}),
						),
					}),
			}),
	})
}
