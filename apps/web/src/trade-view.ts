import type { HtmlBuilder } from "foldkit/html"
import { attemptTurn, projectFor, type SeatId, type TradeOffer } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Match, Option, Result } from "effect"
import { Message, formatTerms, localView, parseTrade, tradeAttempt, type Model } from "./main"

export const tradeControls = ({
	model,
	h,
}: {
	readonly model: Model
	readonly h: HtmlBuilder<Message>
}) => {
	if (model.session.kind !== "playing") return h.div([], [])
	const game = model.session.game
	const phase = localView(game).phase
	const busy = Option.isSome(model.pendingBoard)
	const seatTurn = (seat: SeatId) => projectFor({ game, viewer: seat }).turn

	const proposals = () =>
		Array.flatMap(game.seats, seat => {
			const turn = seatTurn(seat.id)

			return turn.kind === "actions" || turn.kind === "proposing" ? turn.proposals : []
		})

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

	if (Option.isNone(model.tradeDraft)) return h.div([h.Class("trade-controls")], controls)
	const draft = model.tradeDraft.value
	const parsed = parseTrade(draft)

	const preview = Result.match(parsed, {
		onFailure: () => Option.none(),
		onSuccess: terms => Option.some(attemptTurn({ game, attempt: tradeAttempt({ draft, terms }) })),
	})

	const ready = Option.isSome(preview) && preview.value.kind === "accepted"

	const hand = projectFor({ game, viewer: draft.context.expected.seat }).own.hand

	return h.div(
		[h.Class("trade-controls")],
		[
			...controls,
			h.p(
				[],
				[
					`Editing ${draft.context.kind} as seat ${draft.context.expected.seat} to seat ${draft.context.to}. Local shared screen.`,
				],
			),
			...Array.flatMap(["give", "receive"] as const, side =>
				Array.flatMap(Resource.literals, resource => [
					h.label(
						[h.For(`trade-${side}-${resource}`)],
						[
							side === "give"
								? `Give ${resource} (seat ${draft.context.expected.seat} holds ${hand[resource]})`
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
						onNone: () => "Enter whole card counts from 0 to 19.",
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
