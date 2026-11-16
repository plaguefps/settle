import type { HtmlBuilder } from "foldkit/html"
import { type PlayerTurn, type SeatId, type TradeOffer } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Match, Option, Result } from "effect"
import { Message, formatTerms, parseTrade, tradeAttempt } from "./message"
import { type Screen } from "./session-view"

export const tradeControls = ({
	screen,
	h,
}: {
	readonly screen: Screen
	readonly h: HtmlBuilder<Message>
}) => {
	const { table, busy, ui } = screen

	if (table.kind !== "playing") return h.div([], [])
	const phase = table.view.phase
	const seatView = (seat: SeatId) => Array.findFirst(table.seatViews, view => view.own.id === seat)

	// A seat this screen cannot act for has no executable trade controls here.
	const seatTurn = (seat: SeatId): PlayerTurn =>
		Option.match(seatView(seat), { onNone: () => ({ kind: "none" }), onSome: view => view.turn })

	const proposals = () =>
		Array.flatMap(table.seatViews, view =>
			view.turn.kind === "actions" || view.turn.kind === "proposing" ? view.turn.proposals : [],
		)

	const responses = (offer: TradeOffer) => {
		const response = seatTurn(offer.to)
		const proposer = seatTurn(offer.from)

		return [
			h.p(
				[h.AriaLive("polite")],
				[
					`Seat ${offer.from} offers seat ${offer.to}: ${formatTerms(offer.terms)}. Only acceptance moves cards.`,
				],
			),
			...(response.kind === "responding"
				? [
						...Option.toArray(
							Option.map(response.accept, attempt =>
								h.button(
									[
										h.Id("trade-accept"),
										h.Disabled(busy),
										h.OnClick(Message.AttemptedTurn({ attempt })),
									],
									[`Accept as seat ${attempt.expected.seat}`],
								),
							),
						),
						...Option.toArray(
							Option.map(response.rejection, reason =>
								h.p(
									[h.AriaLive("polite")],
									[
										reason.kind === "unaffordable"
											? `Seat ${offer.to} cannot afford the requested cards. Counter or Decline is still available.`
											: `Acceptance unavailable: ${reason.kind}.`,
									],
								),
							),
						),
						...Option.toArray(
							Option.map(response.counter, expected =>
								h.button(
									[
										h.Disabled(busy),
										h.OnClick(
											Message.OpenedTrade({
												context: { kind: "counter", expected, to: offer.from },
											}),
										),
									],
									[`Counter as seat ${expected.seat}`],
								),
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
					h.button(
						[
							h.Id(
								attempt.expected.seat === offer.to
									? "trade-close-recipient"
									: "trade-close-proposer",
							),
							h.Disabled(busy),
							h.OnClick(Message.AttemptedTurn({ attempt })),
						],
						[
							`${attempt.expected.seat === offer.to ? "Decline" : "Cancel"} as seat ${attempt.expected.seat}`,
						],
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
							h.button(
								[
									h.Disabled(busy),
									h.OnClick(Message.OpenedTrade({ context: { kind: "proposal", ...context } })),
								],
								[`Propose as seat ${context.expected.seat} to seat ${context.to}`],
							),
						),
				})

	if (Option.isNone(ui.tradeDraft)) return h.div([h.Class("trade-controls")], controls)
	const draft = ui.tradeDraft.value
	const parsed = parseTrade(draft)

	const preview = Result.match(parsed, {
		onFailure: () => Option.none(),
		onSuccess: terms => table.preview(tradeAttempt({ draft, terms })),
	})

	const ready =
		Result.isSuccess(parsed) && !Option.exists(preview, verdict => verdict.kind === "rejected")

	const hand = Option.map(seatView(draft.context.expected.seat), view => view.own.hand)

	return h.div(
		[h.Class("trade-controls")],
		[
			...controls,
			h.p(
				[],
				[
					`Editing ${draft.context.kind} as seat ${draft.context.expected.seat} to seat ${draft.context.to}.${Option.isSome(screen.local) ? " Local shared screen." : ""}`,
				],
			),
			...Array.flatMap(["give", "receive"] as const, side =>
				Array.flatMap(Resource.literals, resource => [
					h.label(
						[h.For(`trade-${side}-${resource}`)],
						[
							side === "give"
								? `Give ${resource} (seat ${draft.context.expected.seat} holds ${Option.match(hand, { onNone: () => "?", onSome: hand => hand[resource] })})`
								: `Request ${resource} from seat ${draft.context.to}`,
						],
					),
					h.input([
						h.Id(`trade-${side}-${resource}`),
						h.Type("number"),
						h.Min("0"),
						h.Max("19"),
						h.Step("1"),
						h.Value(draft[side][resource]),
						h.Disabled(busy),
						h.OnInput(value =>
							Message.EditedTrade({ context: draft.context, side, resource, value }),
						),
					]),
				]),
			),
			h.p(
				[h.AriaLive("polite")],
				[
					Option.match(preview, {
						onNone: () =>
							Result.isSuccess(parsed)
								? "Ready to offer. The room checks the terms when you send them."
								: "Enter whole card counts from 0 to 19.",
						onSome: preview =>
							Match.value(preview).pipe(
								Match.discriminatorsExhaustive("kind")({
									accepted: () =>
										"Ready to offer. Both bundles must be positive and use different resources.",
									rejected: ({ reason }) => `Offer unavailable: ${reason.kind}.`,
								}),
							),
					}),
				],
			),
			h.button(
				[h.Disabled(busy || !ready), h.OnClick(Message.SubmittedTrade({ draft }))],
				[draft.context.kind === "proposal" ? "Send offer" : "Send counteroffer"],
			),
		],
	)
}
