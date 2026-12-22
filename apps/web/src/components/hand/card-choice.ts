import { CardVector, PlayDevelopmentAttempt, TurnAttempt } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { focusOn } from "../../app/refs"
import { addCard, cardsOf, covers, noCards } from "../../lib/cards"

/** The cards that ask for resources before they are played. */
const ChoiceKind = Schema.Literals(["play-monopoly", "play-year-of-plenty"])

type ChoiceKind = typeof ChoiceKind.Type

const CardChoiceMessage = UiSchema.TaggedEnum({
	ClickedOpen: { kind: ChoiceKind },
	ClickedResource: { resource: Resource },
	ClickedCancel: {},
})

export const CardChoiceEvents = UiSchema.TaggedEnum({ Submitted: { attempt: TurnAttempt } })

const CardChoiceProps = Schema.Struct({
	/** The view on screen. A choice counts only while the view it was made on is still shown. */
	at: Schema.String,
	/** The plays the engine offers, one per kind of card and resources. */
	plays: Schema.Array(PlayDevelopmentAttempt),
	busy: Schema.Boolean,
})

const Choice = Schema.Struct({ kind: ChoiceKind, cards: CardVector })

const CardChoiceModel = Schema.Struct({
	chosen: Schema.Option(Schema.Struct({ at: Schema.String, choice: Choice })),
})

/** One per kind of card that asks for resources. */
const CardOpener = Html.ref("CardOpener", "button")

const CardPicker = Html.ref("CardPicker", "div")

/** The choice made on the view still shown, if any. */
const shown = (
	model: typeof CardChoiceModel.Type,
	{ at }: Pick<typeof CardChoiceProps.Type, "at">,
) =>
	model.chosen.pipe(
		Option.filter(chosen => chosen.at === at),
		Option.map(chosen => chosen.choice),
	)

/** The resources a play takes: one kind for Monopoly, the cards themselves for Year of Plenty. */
const resourcesOf = (play: PlayDevelopmentAttempt) => {
	switch (play.kind) {
		case "play-monopoly":
			return cardsOf(resource => (resource === play.resource ? 1 : 0))
		case "play-year-of-plenty":
			return play.cards
		default:
			return noCards
	}
}

/** The plays still possible once these resources are picked. */
const matching = (
	{ kind, cards }: typeof Choice.Type,
	plays: ReadonlyArray<PlayDevelopmentAttempt>,
) => Array.filter(plays, play => play.kind === kind && covers(cards)(resourcesOf(play)))

/**
 * The resources a Monopoly or a Year of Plenty will take. Picking the last one
 * plays the card. The consumer draws the openers and the five buttons.
 */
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
		ClickedOpen: ($, { kind }) =>
			$.evolve({
				chosen: Option.some({ at: $.props.at, choice: { kind, cards: noCards } }),
			}).run(focusOn(CardPicker)),
		ClickedResource: ($, { resource }) =>
			Option.match(shown($.model, $.props), {
				onNone: () => $.model,
				onSome: choice => {
					const cards = addCard(resource)(choice.cards)
					const plays = matching({ ...choice, cards }, $.props.plays)
					const exact = Array.findFirst(plays, play => covers(resourcesOf(play))(cards))

					if (Option.isSome(exact))
						return $.emit(CardChoiceEvents.Submitted({ attempt: exact.value }))

					return plays.length === 0
						? $.model
						: $.evolve({
								chosen: Option.some({ at: $.props.at, choice: { ...choice, cards } }),
							})
				},
			}),
		ClickedCancel: $ =>
			Option.match(shown($.model, $.props), {
				onNone: () => $.model,
				onSome: ({ kind }) => $.evolve({ chosen: Option.none() }).run(focusOn(CardOpener.at(kind))),
			}),
	},
	subscriptions: ({ model, props }) => [
		Option.isSome(shown(model, props)) &&
			HtmlSubscription.shortcuts([{ key: "Escape", message: CardChoiceMessage.ClickedCancel() }]),
	],
	parts: (p, model) => {
		const { busy, plays } = p.props
		const choice = shown(model, p.props)

		return {
			choice,
			open: p.part("button", (b, kind: ChoiceKind) =>
				b
					.ref(CardOpener.at(kind))
					.disabled(busy)
					.on("click", CardChoiceMessage.ClickedOpen({ kind })),
			),
			picker: p.part("div", b => b.ref(CardPicker).attr("tabindex", String(-1))),
			resource: p.part("button", (b, resource: Resource) =>
				b
					.disabled(
						busy ||
							!Option.exists(
								choice,
								choice =>
									matching({ ...choice, cards: addCard(resource)(choice.cards) }, plays).length > 0,
							),
					)
					.on("click", CardChoiceMessage.ClickedResource({ resource })),
			),
			cancel: p.part("button", b => b.on("click", CardChoiceMessage.ClickedCancel())),
		}
	},
})
