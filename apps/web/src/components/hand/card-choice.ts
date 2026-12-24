import {
	CardVector,
	DevelopmentCard,
	PlayDevelopmentAttempt,
	type PlayerView,
	TradeTerms,
	TurnAttempt,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Equal, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { focusOn } from "../../app/refs"
import { addCard, cardsOf, covers, noCards, takeCard } from "../../lib/cards"
import { noMenu, onRightClick } from "../ui/stepper"

/** The cards this seat may play now, one play per kind of card and resources. */
export const playsOf = ({ turn }: PlayerView) =>
	turn.kind === "actions" || turn.kind === "awaiting-roll" ? turn.plays : []

/** The cards that ask for resources before they are played. */
const ChoiceKind = Schema.Literals(["play-monopoly", "play-year-of-plenty"])

type ChoiceKind = typeof ChoiceKind.Type

/** A development card in this seat's hand, and whether it was bought this turn. */
const HeldCard = Schema.Struct({ card: DevelopmentCard, fresh: Schema.Boolean })

type HeldCard = typeof HeldCard.Type

const CardChoiceMessage = UiSchema.TaggedEnum({
	ClickedCard: { held: HeldCard },
	ClickedPlay: { attempt: PlayDevelopmentAttempt },
	ChangedTable: {},
	ClickedResource: { resource: Resource },
	ClickedReturn: { resource: Resource },
	ClickedCancel: {},
})

export const CardChoiceEvents = UiSchema.TaggedEnum({ Submitted: { attempt: TurnAttempt } })

const CardChoiceProps = Schema.Struct({
	/** The view on screen. A choice counts only while the view it was made on is still shown. */
	at: Schema.String,
	/** The plays the engine offers, one per kind of card and resources. */
	plays: Schema.Array(PlayDevelopmentAttempt),
	busy: Schema.Boolean,
	/** What else this seat has in hand. An open card goes back once this changes, and stays while the others play. */
	beside: Schema.Struct({
		turn: Schema.String,
		piece: Schema.Option(Schema.String),
		trade: Schema.Option(TradeTerms),
	}),
})

const Choice = Schema.Struct({ kind: ChoiceKind, cards: CardVector })

const CardChoiceModel = Schema.Struct({
	/** The card whose words are open. */
	reading: Schema.Option(HeldCard),
	chosen: Schema.Option(Schema.Struct({ at: Schema.String, choice: Choice })),
})

/** One per card in the hand. */
const CardOpener = Html.ref("CardOpener", "button")

const openerKey = ({ card, fresh }: HeldCard) => (fresh ? `${card}-new` : card)

const chosenCard = { "play-monopoly": "monopoly", "play-year-of-plenty": "year-of-plenty" } as const

const CardReader = Html.ref("CardReader", "div")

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

/** Whether the turn asks for something in the place where a card would open. */
const isAsked = ({ beside: { turn } }: Pick<typeof CardChoiceProps.Type, "beside">) =>
	turn === "discarding" || turn === "choosing-victim"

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
 * The development card this seat has open: what it does, with the button that
 * plays it, and then the resources a Monopoly or a Year of Plenty will take.
 * Picking the last one plays the card. The consumer draws the cards, their
 * words and the five resource buttons.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const CardChoice = Html.component({
	name: "CardChoice",
	props: CardChoiceProps,
	model: CardChoiceModel,
	message: CardChoiceMessage,
	events: CardChoiceEvents,
}).make({
	init: () => ({ reading: Option.none(), chosen: Option.none() }),
	onPropsChange: (props, previous) =>
		// oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
		Equal.equals(props.beside, previous.beside) ? undefined : CardChoiceMessage.ChangedTable(),
	update: {
		ClickedCard: ($, { held }) =>
			$.evolve({ reading: Option.some(held), chosen: Option.none() }).run(focusOn(CardReader)),
		ClickedPlay: ($, { attempt }) =>
			attempt.kind === "play-monopoly" || attempt.kind === "play-year-of-plenty"
				? $.evolve({
						reading: Option.none(),
						chosen: Option.some({
							at: $.props.at,
							choice: { kind: attempt.kind, cards: noCards },
						}),
					}).run(focusOn(CardPicker))
				: $.emit(CardChoiceEvents.Submitted({ attempt })),
		ChangedTable: $ => $.evolve({ reading: Option.none(), chosen: Option.none() }),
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
		ClickedReturn: ($, { resource }) =>
			shown($.model, $.props).pipe(
				Option.filter(({ cards }) => cards[resource] > 0),
				Option.match({
					onNone: () => $.model,
					onSome: ({ kind, cards }) =>
						$.evolve({
							chosen: Option.some({
								at: $.props.at,
								choice: { kind, cards: takeCard(resource)(cards) },
							}),
						}),
				}),
			),
		ClickedCancel: $ =>
			shown($.model, $.props).pipe(
				Option.map(({ kind }): HeldCard => ({ card: chosenCard[kind], fresh: false })),
				Option.orElse(() => $.model.reading),
				Option.match({
					onNone: () => $.model,
					onSome: held =>
						$.evolve({ reading: Option.none(), chosen: Option.none() }).run(
							focusOn(CardOpener.at(openerKey(held))),
						),
				}),
			),
	},
	subscriptions: ({ model, props }) => [
		(Option.isSome(model.reading) || Option.isSome(shown(model, props))) &&
			HtmlSubscription.shortcuts([{ key: "Escape", message: CardChoiceMessage.ClickedCancel() }]),
	],
	parts: (p, model) => {
		const { busy, plays } = p.props
		const choice = shown(model, p.props)

		return {
			/** The card whose words are open, if any. */
			reading: model.reading,
			choice,
			open: p.part("button", (b, held: HeldCard) =>
				b
					.ref(CardOpener.at(openerKey(held)))
					.disabled(isAsked(p.props))
					.on("click", CardChoiceMessage.ClickedCard({ held })),
			),
			reader: p.part("div", b => b.ref(CardReader).attr("tabindex", String(-1))),
			play: p.part("button", (b, attempt: PlayDevelopmentAttempt) =>
				b.disabled(busy).on("click", CardChoiceMessage.ClickedPlay({ attempt })),
			),
			picker: p.part("div", b => b.ref(CardPicker).attr("tabindex", String(-1))),
			/** Holds a resource's button. A right click on it takes a picked card back. */
			kind: p.part("div", (b, resource: Resource) =>
				b.on(
					"contextmenu",
					onRightClick({ message: CardChoiceMessage.ClickedReturn({ resource }), busy }),
					noMenu,
				),
			),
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
