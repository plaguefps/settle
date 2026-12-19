import { ProposalContext, SeatId, TradeTerms, TurnAttempt, TurnToken } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Option, Result, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { blankCards, CardFields, parseCards } from "../app/message"
import { focusOn } from "../app/refs"

export const TradeContext = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("proposal"), ...ProposalContext.fields }),
	Schema.Struct({ kind: Schema.Literal("counter"), expected: TurnToken, to: SeatId }),
])

export type TradeContext = typeof TradeContext.Type

const TradeSide = Schema.Literals(["give", "receive"])

const Draft = Schema.Struct({ context: TradeContext, give: CardFields, receive: CardFields })

const TradeDraftMessage = UiSchema.TaggedEnum({
	ClickedOpen: { context: TradeContext },
	EditedCards: { side: TradeSide, resource: Resource, value: Schema.String },
	ClickedSend: {},
})

export const TradeDraftEvents = UiSchema.TaggedEnum({ Submitted: { attempt: TurnAttempt } })

const TradeDraftProps = Schema.Struct({
	/** The view on screen. A draft counts only while the view it was opened on is still shown. */
	at: Schema.String,
	busy: Schema.Boolean,
})

const TradeDraftModel = Schema.Struct({
	opened: Schema.Option(Schema.Struct({ at: Schema.String, draft: Draft })),
})

/** One per side and resource, as `give-lumber`. */
export const TradeField = Html.ref("TradeField", "input")

/** The draft opened on the view still shown, if any. */
const shown = (model: typeof TradeDraftModel.Type, { at }: typeof TradeDraftProps.Type) =>
	model.opened.pipe(
		Option.filter(opened => opened.at === at),
		Option.map(opened => opened.draft),
	)

const attemptOf = ({ context, give, receive }: typeof Draft.Type) =>
	parseCards(give).pipe(
		Result.flatMap(give =>
			Result.flatMap(parseCards(receive), receive =>
				Schema.decodeResult(TradeTerms)({ give, receive }),
			),
		),
		Result.getSuccess,
		Option.map((terms): TurnAttempt =>
			context.kind === "proposal"
				? { kind: "propose-trade", expected: context.expected, to: context.to, terms }
				: { kind: "counter-trade", expected: context.expected, terms },
		),
	)

/**
 * An offer or counteroffer this seat is writing. The consumer draws the
 * openers and the editor. The draft is not keyed by the view: that would
 * remount the openers on every pushed view and drop the focus of one.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const TradeDraft = Html.component({
	name: "TradeDraft",
	props: TradeDraftProps,
	model: TradeDraftModel,
	message: TradeDraftMessage,
	events: TradeDraftEvents,
}).make({
	init: () => ({ opened: Option.none() }),
	update: {
		ClickedOpen: ($, { context }) =>
			$.evolve({
				opened: Option.some({
					at: $.props.at,
					draft: { context, give: blankCards, receive: blankCards },
				}),
			}).run(focusOn(TradeField.at("give-lumber"))),
		EditedCards: ($, { side, resource, value }) =>
			Option.match(shown($.model, $.props), {
				onNone: () => $.model,
				onSome: draft =>
					$.evolve({
						opened: Option.some({
							at: $.props.at,
							draft: { ...draft, [side]: { ...draft[side], [resource]: value } },
						}),
					}),
			}),
		ClickedSend: $ =>
			shown($.model, $.props).pipe(
				Option.flatMap(attemptOf),
				Option.match({
					onNone: () => $.model,
					onSome: attempt => $.emit(TradeDraftEvents.Submitted({ attempt })),
				}),
			),
	},
	parts: (p, model) => {
		const draft = shown(model, p.props)
		const ready = draft.pipe(Option.flatMap(attemptOf), Option.isSome)

		return {
			context: Option.map(draft, draft => draft.context),
			ready,
			open: p.part("button", (b, context: TradeContext) =>
				b.disabled(p.props.busy).on("click", TradeDraftMessage.ClickedOpen({ context })),
			),
			field: p.part("input", (b, side: typeof TradeSide.Type, resource: Resource) =>
				b
					.ref(TradeField.at(`${side}-${resource}`))
					.value(Option.match(draft, { onNone: () => "", onSome: draft => draft[side][resource] }))
					.disabled(p.props.busy)
					.on("input", ({ value }) => TradeDraftMessage.EditedCards({ side, resource, value })),
			),
			send: p.part("button", b =>
				b.disabled(p.props.busy || !ready).on("click", TradeDraftMessage.ClickedSend()),
			),
		}
	},
})
