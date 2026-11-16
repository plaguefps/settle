import type { HtmlBuilder } from "foldkit/html"
import { type PlayerTurn, type SeatId, type TradeOffer } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Result } from "effect"
import { Message, formatTerms, parseTrade } from "./message"
import { tradeExpected } from "./online"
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
										h.OnClick(Message.OpenedTrade({ target: { kind: "counter", to: offer.from } })),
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
									h.OnClick(Message.OpenedTrade({ target: { kind: "proposal", to: context.to } })),
								],
								[`Propose as seat ${context.expected.seat} to seat ${context.to}`],
							),
						),
				})

	if (Option.isNone(ui.tradeDraft)) return h.div([h.Class("trade-controls")], controls)
	const draft = ui.tradeDraft.value
	const parsed = parseTrade(draft)

	// Drafts outlive views; the submit carries the token of the view on screen.
	const target = { kind: draft.kind, to: draft.to }
	const expected = tradeExpected({ view, target })
	const ready = Result.isSuccess(parsed) && Option.isSome(expected)

	return h.div(
		[h.Class("trade-controls")],
		[
			...controls,
			h.p([], [`Editing ${draft.kind} as seat ${view.own.id} to seat ${draft.to}.`]),
			...Array.flatMap(["give", "receive"] as const, side =>
				Array.flatMap(Resource.literals, resource => [
					h.label(
						[h.For(`trade-${side}-${resource}`)],
						[
							side === "give"
								? `Give ${resource} (seat ${view.own.id} holds ${view.own.hand[resource]})`
								: `Request ${resource} from seat ${draft.to}`,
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
						h.OnInput(value => Message.EditedTrade({ target, side, resource, value })),
					]),
				]),
			),
			h.p(
				[h.AriaLive("polite")],
				[
					ready
						? "Ready to offer. The room checks the terms when you send them."
						: "Enter whole card counts from 0 to 19.",
				],
			),
			h.button(
				[
					h.Disabled(busy || !ready),
					...Option.toArray(
						Option.map(expected, expected =>
							h.OnClick(Message.SubmittedTrade({ target, expected })),
						),
					),
				],
				[draft.kind === "proposal" ? "Send offer" : "Send counteroffer"],
			),
		],
	)
}
