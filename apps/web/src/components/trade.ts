import type { Html } from "@effect/ui/html"
import { type PlayerTurn, type SeatId, type TradeOffer } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Result } from "effect"
import { Message, formatTerms, parseTrade } from "../app/message"
import { TradeClose, TradeField } from "../app/refs"
import { type Screen } from "../app/screen"

export const tradeControls = ({
	screen,
	h,
}: {
	readonly screen: Screen
	readonly h: Html.H<Message>
}) => {
	const { table, busy, ui } = screen

	if (table.kind !== "playing") return h.div
	const { view } = table
	const phase = view.phase

	// Another seat's options never reach this browser, so it has no trade controls for them.
	const seatTurn = (seat: SeatId): PlayerTurn =>
		seat === view.own.id ? view.turn : { kind: "none" }

	const proposals = () =>
		view.turn.kind === "actions" || view.turn.kind === "proposing" ? view.turn.proposals : []

	const responses = (offer: TradeOffer) => {
		const response = seatTurn(offer.to)
		const proposer = seatTurn(offer.from)

		return [
			h.p
				.attr("aria-live", "polite")
				.children(
					`Seat ${offer.from} offers seat ${offer.to}: ${formatTerms(offer.terms)}. Only acceptance moves cards.`,
				),
			...(response.kind === "responding"
				? [
						...Option.toArray(
							Option.map(response.accept, attempt =>
								h.button
									.id("trade-accept")
									.disabled(busy)
									.on("click", Message.AttemptedTurn({ attempt }))
									.children(`Accept as seat ${attempt.expected.seat}`),
							),
						),
						...Option.toArray(
							Option.map(response.rejection, reason =>
								h.p
									.attr("aria-live", "polite")
									.children(
										reason.kind === "unaffordable"
											? `Seat ${offer.to} cannot afford the requested cards. Counter or Decline is still available.`
											: `Acceptance unavailable: ${reason.kind}.`,
									),
							),
						),
						...Option.toArray(
							Option.map(response.counter, expected =>
								h.button
									.disabled(busy)
									.on(
										"click",
										Message.OpenedTrade({
											context: { kind: "counter", expected, to: offer.from },
										}),
									)
									.children(`Counter as seat ${expected.seat}`),
							),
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

	const controls =
		phase.kind !== "actions"
			? []
			: Option.match(phase.offer, {
					onSome: responses,
					onNone: () =>
						Array.map(proposals(), context =>
							h.button
								.disabled(busy)
								.on("click", Message.OpenedTrade({ context: { kind: "proposal", ...context } }))
								.children(`Propose as seat ${context.expected.seat} to seat ${context.to}`),
						),
				})

	if (Option.isNone(ui.tradeDraft)) return h.div.class("trade-controls").children(controls)
	const draft = ui.tradeDraft.value
	const parsed = parseTrade(draft)

	const ready = Result.isSuccess(parsed)

	const hand = Option.liftPredicate(
		view.own.hand,
		() => draft.context.expected.seat === view.own.id,
	)

	return h.div.class("trade-controls").children(
		...controls,
		h.p.children(
			`Editing ${draft.context.kind} as seat ${draft.context.expected.seat} to seat ${draft.context.to}.`,
		),
		...Array.flatMap(["give", "receive"] as const, side =>
			Array.flatMap(Resource.literals, resource => [
				h.label
					.attr("for", `trade-${side}-${resource}`)
					.children(
						side === "give"
							? `Give ${resource} (seat ${draft.context.expected.seat} holds ${Option.match(hand, { onNone: () => "?", onSome: hand => hand[resource] })})`
							: `Request ${resource} from seat ${draft.context.to}`,
					),
				h.input
					.ref(TradeField.at(`${side}-${resource}`))
					.id(`trade-${side}-${resource}`)
					.attr("type", "number")
					.attr("min", "0")
					.attr("max", "19")
					.attr("step", "1")
					.value(draft[side][resource])
					.disabled(busy)
					.on("input", ({ value }) =>
						Message.EditedTrade({ context: draft.context, side, resource, value }),
					),
			]),
		),
		h.p
			.attr("aria-live", "polite")
			.children(
				ready
					? "Ready to offer. The room checks the terms when you send them."
					: "Enter whole card counts from 0 to 19.",
			),
		h.button
			.disabled(busy || !ready)
			.on("click", Message.SubmittedTrade({ draft }))
			.children(draft.context.kind === "proposal" ? "Send offer" : "Send counteroffer"),
	)
}
