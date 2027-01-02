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
import { Html } from "effect/ui/html"
import { Drawer } from "effect/ui/kit"
import { focusOn } from "../../app/refs"
import { addCard, cardsOf, covers, noCards, takeCard } from "../../lib/cards"
import { pressable } from "../ui/pressable"
import { isKeyPress, sheetEvents, sheetProps } from "../ui/sheet"

/** The cards this seat may play now, one play per kind of card and resources. */
export const playsOf = ({ turn }: PlayerView) =>
	turn.kind === "actions" || turn.kind === "awaiting-roll" ? turn.plays : []

/** The cards that ask for resources before they are played. */
const ChoiceKind = Schema.Literals(["play-monopoly", "play-year-of-plenty"])

type ChoiceKind = typeof ChoiceKind.Type

/** A development card in this seat's hand, and whether it was bought this turn. */
const HeldCard = Schema.Struct({ card: DevelopmentCard, fresh: Schema.Boolean })

type HeldCard = typeof HeldCard.Type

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

const CardChoiceMessage = UiSchema.TaggedEnum({
	ClickedCard: { held: HeldCard, byKey: Schema.Boolean },
	ClickedPlay: { attempt: PlayDevelopmentAttempt, byKey: Schema.Boolean },
	/** The table changed around an open card or choice, which was open on `on`. */
	ChangedTable: { on: CardChoiceProps },
	ClickedResource: { resource: Resource },
	ClickedReturn: { resource: Resource },
	ClickedCancel: {},
})

const Choice = Schema.Struct({ kind: ChoiceKind, cards: CardVector })

const CardChoiceModel = Schema.Struct({
	/** The card whose words are open. */
	reading: Schema.Option(HeldCard),
	chosen: Schema.Option(Schema.Struct({ at: Schema.String, choice: Choice })),
	/** Whether a key opened the sheet that is up, or was last. */
	byKey: Schema.Boolean,
	/** What each sheet last held, which it still shows while it slides away. */
	leftReading: Schema.Option(Schema.Struct({ on: CardChoiceProps, held: HeldCard })),
	leftChoice: Schema.Option(Schema.Struct({ on: CardChoiceProps, choice: Choice })),
})

/** One per card in the hand. */
const CardOpener = Html.ref("CardOpener", "button")

const openerKey = ({ card, fresh }: HeldCard) => (fresh ? `${card}-new` : card)

const chosenCard = { "play-monopoly": "monopoly", "play-year-of-plenty": "year-of-plenty" } as const

/** The choice made on the view still shown, if any. */
const shown = (
	model: typeof CardChoiceModel.Type,
	{ at }: Pick<typeof CardChoiceProps.Type, "at">,
) =>
	model.chosen.pipe(
		Option.filter(chosen => chosen.at === at),
		Option.map(chosen => chosen.choice),
	)

/** The model once whatever was open on `on` is away. */
const putAway = (
	model: typeof CardChoiceModel.Type,
	on: typeof CardChoiceProps.Type,
): Omit<typeof CardChoiceModel.Type, "byKey"> => ({
	reading: Option.none(),
	chosen: Option.none(),
	leftReading: model.reading.pipe(
		Option.map(held => ({ on, held })),
		Option.orElse(() => model.leftReading),
	),
	leftChoice: shown(model, on).pipe(
		Option.map(choice => ({ on, choice })),
		Option.orElse(() => model.leftChoice),
	),
})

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
	init: () => ({
		reading: Option.none(),
		chosen: Option.none(),
		byKey: false,
		leftReading: Option.none(),
		leftChoice: Option.none(),
	}),
	onPropsChange: (props, previous) =>
		// A choice counts only on the view it was made on. An open card stays while the others play.
		props.at === previous.at && Equal.equals(props.beside, previous.beside)
			? // oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
				undefined
			: CardChoiceMessage.ChangedTable({ on: previous }),
	update: {
		ClickedCard: ($, { held, byKey }) =>
			$.evolve({
				...putAway($.model, $.props),
				reading: Option.some(held),
				byKey,
			}),
		ClickedPlay: ($, { attempt, byKey }) =>
			attempt.kind === "play-monopoly" || attempt.kind === "play-year-of-plenty"
				? $.evolve({
						...putAway($.model, $.props),
						byKey,
						chosen: Option.some({
							at: $.props.at,
							choice: { kind: attempt.kind, cards: noCards },
						}),
					})
				: $.emit(CardChoiceEvents.Submitted({ attempt })),
		ChangedTable: ($, { on }) => {
			const away = putAway($.model, on)

			return $.evolve(
				Equal.equals($.props.beside, on.beside)
					? { ...away, reading: $.model.reading, leftReading: $.model.leftReading }
					: away,
			)
		},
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
						$.evolve(putAway($.model, $.props)).run(focusOn(CardOpener.at(openerKey(held)))),
				}),
			),
	},
	parts: (p, model) => {
		const choice = shown(model, p.props)

		/** What each sheet shows: what is open, or what last was while it slides away. */
		const drawnReading = model.reading.pipe(
			Option.map(held => ({ on: p.props, held })),
			Option.orElse(() => model.leftReading),
		)

		const drawnChoice = choice.pipe(
			Option.map(choice => ({ on: p.props, choice })),
			Option.orElse(() => model.leftChoice),
		)

		const onEmit = sheetEvents(() => CardChoiceMessage.ClickedCancel())

		const common = {
			/** The card whose words are open, if any. */
			reading: model.reading,
			choice,
			drawnReading,
			drawnChoice,
			open: p.part("button", (b, held: HeldCard) =>
				pressable({
					element: b.ref(CardOpener.at(openerKey(held))),
					disabled: isAsked(p.props),
					onPress: event => CardChoiceMessage.ClickedCard({ held, byKey: isKeyPress(event) }),
				}),
			),
			play: p.part("button", (b, attempt: PlayDevelopmentAttempt) =>
				pressable({
					element: b,
					disabled: Option.exists(drawnReading, ({ on }) => on.busy),
					onPress: event => CardChoiceMessage.ClickedPlay({ attempt, byKey: isKeyPress(event) }),
				}),
			),
			/** Holds a resource's button. A right click on it takes a picked card back. */
			kind: p.part("div", (b, resource: Resource) =>
				b.on(
					"contextmenu",
					({ pointerType }) =>
						// A long press on a touch screen is reported as a right click too.
						pointerType === "touch" || Option.exists(drawnChoice, ({ on }) => on.busy)
							? // oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
								undefined
							: CardChoiceMessage.ClickedReturn({ resource }),
					// Keeps the browser's own menu closed over the cards, even with none left to take back.
					{ preventDefault: "always" },
				),
			),
			resource: p.part("button", (b, resource: Resource) =>
				pressable({
					element: b,
					disabled: !Option.exists(
						drawnChoice,
						({ on, choice }) =>
							!on.busy &&
							matching({ ...choice, cards: addCard(resource)(choice.cards) }, on.plays).length > 0,
					),
					onPress: CardChoiceMessage.ClickedResource({ resource }),
				}),
			),
		}

		return p.child(Drawer, {
			key: "reader",
			props: sheetProps({
				id: "card-reader",
				open: Option.isSome(model.reading),
				focusedBy: model.byKey ? "keyboard" : "pointer",
			}),
			onEmit,
			parts: reader =>
				p.child(Drawer, {
					key: "picker",
					props: sheetProps({
						id: "card-choice",
						open: Option.isSome(choice),
						focusedBy: model.byKey ? "keyboard" : "pointer",
					}),
					onEmit,
					parts: picker => ({ ...common, reader, picker }),
				}),
		})
	},
})
