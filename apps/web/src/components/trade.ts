import type { Html } from "effect/ui/html"
import { type PlayerTurn, type SeatId, type TradeOffer } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { cva } from "class-variance-authority"
import { cn } from "cn"
import { Array, Option } from "effect"
import { formatCards, formatTerms, Message } from "../app/message"
import { TradeClose } from "../app/refs"
import { type Screen } from "../app/screen"
import { button, numberField } from "./styles"
import { TradeDraft } from "./trade-draft"

/** The trade controls. They stand out while an offer waits for this seat's answer. */
const controlsBox = cva("grid gap-2 empty:hidden", {
	variants: {
		asked: {
			true: "my-2 rounded-md border border-l-4 border-line border-l-warning bg-white p-3",
			false: "",
		},
	},
})

/** The draft's opener part, applied to the button that opens it on a context. */
type OpenTrade = Parameters<Parameters<typeof TradeDraft>[1]["view"]>[0]["open"]

export const tradeControls = ({
	screen,
	h,
}: {
	readonly screen: Screen
	readonly h: Html.H<Message>
}) => {
	const { table, busy, at } = screen

	if (table.kind !== "playing") return h.div
	const { view } = table
	const phase = view.phase

	// Another seat's options never reach this browser, so it has no trade controls for them.
	const seatTurn = (seat: SeatId): PlayerTurn =>
		seat === view.own.id ? view.turn : { kind: "none" }

	const proposals = () =>
		view.turn.kind === "actions" || view.turn.kind === "proposing" ? view.turn.proposals : []

	const responses = (offer: TradeOffer, open: OpenTrade) => {
		const response = seatTurn(offer.to)
		const proposer = seatTurn(offer.from)

		return [
			response.kind === "responding"
				? h.p
						.attr("aria-live", "polite")
						.class(cn("text-15 font-semibold"))
						.children(
							`Seat ${offer.from} offers you ${formatCards(offer.terms.give)} for your ${formatCards(offer.terms.receive)}.`,
						)
				: h.p
						.attr("aria-live", "polite")
						.children(
							`Seat ${offer.from} offers seat ${offer.to}: ${formatTerms(offer.terms)}. Only acceptance moves cards.`,
						),
			...(response.kind === "responding"
				? [
						...response.accept.pipe(
							Option.map(attempt =>
								h.button
									.class(button({ size: "full" }))
									.id("trade-accept")
									.disabled(busy)
									.on("click", Message.AttemptedTurn({ attempt }))
									.children(`Accept as seat ${attempt.expected.seat}`),
							),
							Option.toArray,
						),
						...response.rejection.pipe(
							Option.map(reason =>
								h.p
									.attr("aria-live", "polite")
									.children(
										reason.kind === "unaffordable"
											? "You do not hold those cards. You can counter or decline."
											: `Acceptance unavailable: ${reason.kind}.`,
									),
							),
							Option.toArray,
						),
						...response.counter.pipe(
							Option.map(expected =>
								open(h.button.class(button({ size: "full" })), {
									kind: "counter",
									expected,
									to: offer.from,
								}).children(`Counter as seat ${expected.seat}`),
							),
							Option.toArray,
						),
					]
				: []),
			...Array.map(
				[
					...(proposer.kind === "offering" ? [proposer.close] : []),
					...(response.kind === "responding" ? [response.close] : []),
				],
				attempt =>
					h.button
						.class(button({ size: "full" }))
						.ref(TradeClose.at(attempt.expected.seat === offer.to ? "recipient" : "proposer"))
						.id(
							attempt.expected.seat === offer.to ? "trade-close-recipient" : "trade-close-proposer",
						)
						.disabled(busy)
						.on("click", Message.AttemptedTurn({ attempt }))
						.children(
							`${attempt.expected.seat === offer.to ? "Decline" : "Cancel"} as seat ${attempt.expected.seat}`,
						),
			),
		]
	}

	const controls = (open: OpenTrade) =>
		phase.kind !== "actions"
			? []
			: Option.match(phase.offer, {
					onSome: offer => responses(offer, open),
					onNone: () =>
						Array.map(proposals(), context =>
							open(h.button.class(button({ size: "full" })), {
								kind: "proposal",
								...context,
							}).children(`Propose as seat ${context.expected.seat} to seat ${context.to}`),
						),
				})

	return TradeDraft(h, {
		props: { at, busy },
		onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
		view: tradeDraft =>
			h.div
				.attr("data-slot", "trade-controls")
				.class(controlsBox({ asked: view.turn.kind === "responding" }))
				.children(
					...controls(tradeDraft.open),
					...Option.match(tradeDraft.context, {
						onNone: () => [],
						onSome: context => [
							h.p.children(
								`Editing ${context.kind} as seat ${context.expected.seat} to seat ${context.to}.`,
							),
							...Array.flatMap(["give", "receive"] as const, side =>
								Array.flatMap(Resource.literals, resource => [
									h.label
										.class(cn("font-semibold"))
										.attr("for", `trade-${side}-${resource}`)
										.children(
											side === "give"
												? `Give ${resource} (seat ${context.expected.seat} holds ${view.own.hand[resource]})`
												: `Request ${resource} from seat ${context.to}`,
										),
									tradeDraft.field(
										h.input
											.class(numberField({ size: "full" }))
											.id(`trade-${side}-${resource}`)
											.attr("type", "number")
											.attr("min", "0")
											.attr("max", "19")
											.attr("step", "1"),
										side,
										resource,
									),
								]),
							),
							h.p
								.attr("aria-live", "polite")
								.children(
									tradeDraft.ready
										? "Ready to offer. The room checks the terms when you send them."
										: "Enter whole card counts from 0 to 19.",
								),
							tradeDraft
								.send(h.button.class(button({ size: "full" })))
								.children(context.kind === "proposal" ? "Send offer" : "Send counteroffer"),
						],
					}),
				),
	})
}
