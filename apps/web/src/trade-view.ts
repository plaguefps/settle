import type { HtmlBuilder } from "foldkit/html"
import { attemptTurn, projectGame } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Match, Option, Result } from "effect"
import { Message, formatTerms, parseTrade, tradeAttempt, type Model } from "./main"

export const tradeControls = ({
	model,
	h,
}: {
	readonly model: Model
	readonly h: HtmlBuilder<Message>
}) => {
	if (model.session.kind !== "playing") return h.div([], [])
	const game = model.session.game
	const view = projectGame({ game })
	const turn = view.turn
	const busy = Option.isSome(model.pendingBoard)

	const controls =
		turn.kind === "actions"
			? Array.map(turn.proposals, context =>
					h.button(
						[
							h.Disabled(busy),
							h.OnClick(Message.OpenedTrade({ context: { kind: "proposal", ...context } })),
						],
						[`Propose as seat ${context.expected.seat} to seat ${context.to}`],
					),
				)
			: turn.kind === "trade-offered"
				? [
						h.p(
							[h.AriaLive("polite")],
							[
								`Seat ${turn.offer.from} offers seat ${turn.offer.to}: ${formatTerms(turn.offer.terms)}. Only acceptance moves cards.`,
							],
						),
						...Option.toArray(
							Option.map(turn.accept, attempt =>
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
							Option.map(turn.rejection, reason =>
								h.p(
									[h.AriaLive("polite")],
									[
										reason.kind === "unaffordable"
											? `Seat ${turn.offer.to} cannot afford the requested cards. Counter or Decline is still available.`
											: `Acceptance unavailable: ${reason.kind}.`,
									],
								),
							),
						),
						...Option.toArray(
							Option.map(turn.counter, expected =>
								h.button(
									[
										h.Disabled(busy),
										h.OnClick(
											Message.OpenedTrade({
												context: { kind: "counter", expected, to: turn.offer.from },
											}),
										),
									],
									[`Counter as seat ${expected.seat}`],
								),
							),
						),
						...Array.map(turn.closes, attempt =>
							h.button(
								[
									h.Id(
										attempt.expected.seat === turn.offer.to
											? "trade-close-recipient"
											: "trade-close-proposer",
									),
									h.Disabled(busy),
									h.OnClick(Message.AttemptedTurn({ attempt })),
								],
								[
									`${attempt.expected.seat === turn.offer.to ? "Decline" : "Cancel"} as seat ${attempt.expected.seat}`,
								],
							),
						),
					]
				: []

	if (Option.isNone(model.tradeDraft)) return h.div([h.Class("trade-controls")], controls)
	const draft = model.tradeDraft.value
	const parsed = parseTrade(draft)

	const preview = Result.match(parsed, {
		onFailure: () => Option.none(),
		onSuccess: terms => Option.some(attemptTurn({ game, attempt: tradeAttempt({ draft, terms }) })),
	})

	const ready = Option.isSome(preview) && preview.value.kind === "accepted"

	const hand = (id: typeof draft.context.to) =>
		// Trade editors open with validated participants and are cleared when their game context changes.
		Option.getOrThrow(Array.findFirst(view.seats, seat => seat.id === id)).hand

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
							`${side === "give" ? "Give" : "Request"} ${resource} (seat ${side === "give" ? draft.context.expected.seat : draft.context.to} holds ${hand(side === "give" ? draft.context.expected.seat : draft.context.to)[resource]})`,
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
