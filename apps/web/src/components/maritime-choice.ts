import { MaritimeAttempt, TurnAttempt } from "@settle/game-engine"
import { Array, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const MaritimeChoiceMessage = UiSchema.TaggedEnum({
	ChoseExchange: { attempt: Schema.Option(MaritimeAttempt) },
	ClickedExchange: {},
})

export const MaritimeChoiceEvents = UiSchema.TaggedEnum({ Submitted: { attempt: TurnAttempt } })

const MaritimeChoiceProps = Schema.Struct({
	/** The view on screen. A choice counts only while the view it was made on is still shown. */
	at: Schema.String,
	offered: Schema.Array(MaritimeAttempt),
	busy: Schema.Boolean,
})

const MaritimeChoiceModel = Schema.Struct({
	chosen: Schema.Option(Schema.Struct({ at: Schema.String, attempt: MaritimeAttempt })),
})

/** An exchange's option value, as `grain:ore`. */
export const pairOf = ({ give, receive }: Pick<MaritimeAttempt, "give" | "receive">) =>
	`${give}:${receive}`

/** The exchange chosen on the view still shown, if any. */
const shown = (model: typeof MaritimeChoiceModel.Type, { at }: typeof MaritimeChoiceProps.Type) =>
	model.chosen.pipe(
		Option.filter(chosen => chosen.at === at),
		Option.map(chosen => chosen.attempt),
	)

/** The bank or port exchange this seat picked. The consumer draws the picker and the button. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const MaritimeChoice = Html.component({
	name: "MaritimeChoice",
	props: MaritimeChoiceProps,
	model: MaritimeChoiceModel,
	message: MaritimeChoiceMessage,
	events: MaritimeChoiceEvents,
}).make({
	init: () => ({ chosen: Option.none() }),
	update: {
		ChoseExchange: ($, { attempt }) =>
			$.evolve({ chosen: Option.map(attempt, attempt => ({ at: $.props.at, attempt })) }),
		ClickedExchange: $ =>
			Option.match(shown($.model, $.props), {
				onNone: () => $.model,
				onSome: attempt => $.emit(MaritimeChoiceEvents.Submitted({ attempt })),
			}),
	},
	parts: (p, model) => {
		const chosen = shown(model, p.props)

		return {
			chosen,
			picker: p.part("select", b =>
				b
					.value(Option.match(chosen, { onNone: () => "", onSome: pairOf }))
					.disabled(p.props.busy)
					.on("change", ({ value }) =>
						MaritimeChoiceMessage.ChoseExchange({
							attempt: Array.findFirst(p.props.offered, attempt => pairOf(attempt) === value),
						}),
					),
			),
			exchange: p.part("button", b =>
				b.disabled(p.props.busy).on("click", MaritimeChoiceMessage.ClickedExchange()),
			),
		}
	},
})
