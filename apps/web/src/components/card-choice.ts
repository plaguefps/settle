import { PlayDevelopmentAttempt, TurnAttempt } from "@settle/game-engine"
import { Array, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { cardLabel } from "../app/message"
import { focusOn } from "../app/refs"

const CardChoiceMessage = UiSchema.TaggedEnum({
	ClickedOpen: { choice: PlayDevelopmentAttempt },
	ChoseCards: { label: Schema.String },
	ClickedCancel: {},
	ClickedPlay: {},
})

export const CardChoiceEvents = UiSchema.TaggedEnum({ Submitted: { attempt: TurnAttempt } })

const CardChoiceProps = Schema.Struct({
	/** The view on screen. A choice counts only while the view it was made on is still shown. */
	at: Schema.String,
	/** The plays that need a resource choice, one per kind of card and resources. */
	plays: Schema.Array(PlayDevelopmentAttempt),
	busy: Schema.Boolean,
})

const CardChoiceModel = Schema.Struct({
	chosen: Schema.Option(Schema.Struct({ at: Schema.String, choice: PlayDevelopmentAttempt })),
})

/** One per kind of card that needs a resource choice, as `play-monopoly`. */
export const CardOpener = Html.ref("CardOpener", "button")

export const CardPicker = Html.ref("CardPicker", "select")

/** The choice made on the view still shown, if any. */
const shown = (model: typeof CardChoiceModel.Type, { at }: typeof CardChoiceProps.Type) =>
	model.chosen.pipe(
		Option.filter(chosen => chosen.at === at),
		Option.map(chosen => chosen.choice),
	)

/** The plays of the chosen card, one per resources it could take. */
const candidates = (
	choice: Option.Option<PlayDevelopmentAttempt>,
	plays: ReadonlyArray<PlayDevelopmentAttempt>,
) => Array.filter(plays, play => Option.exists(choice, choice => choice.kind === play.kind))

/** The resources a Year of Plenty or Monopoly will take. The consumer draws the openers and the picker. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const CardChoice = Html.component({
	name: "CardChoice",
	props: CardChoiceProps,
	model: CardChoiceModel,
	message: CardChoiceMessage,
	events: CardChoiceEvents,
}).make({
	init: () => ({ chosen: Option.none() }),
	update: {
		ClickedOpen: ($, { choice }) =>
			$.evolve({ chosen: Option.some({ at: $.props.at, choice }) }).run(focusOn(CardPicker)),
		ChoseCards: ($, { label }) =>
			Option.match(
				Array.findFirst(
					candidates(shown($.model, $.props), $.props.plays),
					play => cardLabel(play) === label,
				),
				{
					onNone: () => $.model,
					onSome: choice => $.evolve({ chosen: Option.some({ at: $.props.at, choice }) }),
				},
			),
		ClickedCancel: $ =>
			Option.match(shown($.model, $.props), {
				onNone: () => $.model,
				onSome: choice =>
					$.evolve({ chosen: Option.none() }).run(focusOn(CardOpener.at(choice.kind))),
			}),
		ClickedPlay: $ =>
			Option.match(shown($.model, $.props), {
				onNone: () => $.model,
				onSome: attempt => $.emit(CardChoiceEvents.Submitted({ attempt })),
			}),
	},
	parts: (p, model) => {
		const choice = shown(model, p.props)

		return {
			choice,
			candidates: candidates(choice, p.props.plays),
			open: p.part("button", (b, play: PlayDevelopmentAttempt) =>
				b
					.ref(CardOpener.at(play.kind))
					.on("click", CardChoiceMessage.ClickedOpen({ choice: play })),
			),
			picker: p.part("select", b =>
				b
					.ref(CardPicker)
					.value(Option.match(choice, { onNone: () => "", onSome: cardLabel }))
					.on("change", ({ value }) => CardChoiceMessage.ChoseCards({ label: value })),
			),
			play: p.part("button", b =>
				b.disabled(p.props.busy).on("click", CardChoiceMessage.ClickedPlay()),
			),
			cancel: p.part("button", b => b.on("click", CardChoiceMessage.ClickedCancel())),
		}
	},
})
