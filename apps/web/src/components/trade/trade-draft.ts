import {
	BankRates,
	bankPays,
	CardVector,
	MaritimeAttempt,
	PlayerTurn,
	SeatId,
	type TradeOffer,
	TradeTerms,
	TurnAttempt,
	TurnToken,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Drawer } from "effect/ui/kit"
import { focusOn } from "../../app/refs"
import { addCard, takeCard, cardsOf, covers, noCards, totalOf } from "../../lib/cards"
import { isKeyPress, sheetEvents, sheetProps } from "../ui/sheet"
import { noMenu, onRightClick } from "../ui/stepper"

const TradeSide = Schema.Literals(["give", "receive"])

export const TradeDraftEvents = UiSchema.TaggedEnum({ Submitted: { attempt: TurnAttempt } })

const TradeDraftProps = Schema.Struct({
	/** The view on screen. A draft counts only while the view it was opened on is still shown. */
	at: Schema.String,
	busy: Schema.Boolean,
	hand: CardVector,
	/** How many of each resource the bank takes for one card. */
	rates: Schema.Option(BankRates),
	/** The bank and port exchanges for one card open to this seat. */
	maritime: Schema.Array(MaritimeAttempt),
	/** The cards the bank holds. */
	bank: CardVector,
	/** The token to open or replace a table trade offer. */
	proposal: Schema.Option(TurnToken),
	/** The open offer this seat may counter, in this seat's own give/receive orientation. */
	counter: Schema.Option(Schema.Struct({ expected: TurnToken, from: SeatId, terms: TradeTerms })),
})

type Props = typeof TradeDraftProps.Type

const TradeDraftMessage = UiSchema.TaggedEnum({
	ClickedOpen: { key: Schema.String, terms: Schema.Option(TradeTerms), byKey: Schema.Boolean },
	ClickedAdd: { side: TradeSide, resource: Resource },
	ClickedRemove: { side: TradeSide, resource: Resource },
	ClickedBank: {},
	ClickedSend: {},
	ClickedCancel: {},
	/** A newer view put the builder away, which was open on `on`. */
	ChangedView: { on: TradeDraftProps },
})

const TradeDraftModel = Schema.Struct({
	opened: Schema.Option(
		Schema.Struct({
			at: Schema.String,
			key: Schema.String,
			terms: TradeTerms,
			byKey: Schema.Boolean,
		}),
	),
	/** What the builder last held, which it still shows while it slides away. */
	left: Schema.Option(Schema.Struct({ on: TradeDraftProps, terms: TradeTerms })),
})

const TradeOpener = Html.ref("TradeOpener", "button")

/** The terms entered on the view still shown, if any. */
const shown = (model: typeof TradeDraftModel.Type, { at }: Pick<Props, "at">) =>
	model.opened.pipe(
		Option.filter(opened => opened.at === at),
		Option.map(opened => opened.terms),
	)

/** The model once the builder that was open on `on` is away. */
const putAway = (
	model: typeof TradeDraftModel.Type,
	on: Props,
): Partial<typeof TradeDraftModel.Type> => ({
	opened: Option.none(),
	left: Option.map(shown(model, on), terms => ({ on, terms })),
})

/**
 * Whether one more card fits a side. A seat gives only cards it holds. No
 * resource is on both sides, since such a trade is not allowed.
 */
const fits = (
	terms: TradeTerms,
	hand: CardVector,
	side: typeof TradeSide.Type,
	resource: Resource,
) =>
	side === "give"
		? terms.give[resource] < hand[resource] && terms.receive[resource] === 0
		: terms.give[resource] === 0 && terms.receive[resource] < 19

/** How many cards the bank pays for what is given, if that is worth any. */
const bankOffer = ({ give }: TradeTerms, { rates }: Pick<Props, "rates">) =>
	rates.pipe(
		Option.flatMap(rates => bankPays({ rates, give })),
		Option.filter(cards => cards > 0),
	)

/**
 * The exchange with the bank that is exactly these terms, if this seat may make
 * it. Exchanges for one card stack, so it carries their common token.
 */
const exchangeOf = (
	terms: TradeTerms,
	props: Pick<Props, "rates" | "maritime" | "bank">,
): Option.Option<TurnAttempt> =>
	Option.contains(bankOffer(terms, props), totalOf(terms.receive)) &&
	covers(terms.receive)(props.bank)
		? Option.map(Array.head(props.maritime), exchange => ({ ...exchange, terms }))
		: Option.none()

const isComplete = (terms: TradeTerms) => totalOf(terms.give) > 0 && totalOf(terms.receive) > 0

/**
 * The attempt that sends these terms: a respondent's counter (flipped back to
 * the offeror's orientation) or the active seat's table offer.
 */
const offerAttempt = (
	terms: TradeTerms,
	{ counter, proposal }: Pick<Props, "counter" | "proposal">,
): Option.Option<TurnAttempt> =>
	isComplete(terms)
		? counter.pipe(
				Option.map(({ expected }): TurnAttempt => ({
					kind: "respond-trade",
					expected,
					response: {
						kind: "countered",
						terms: { give: terms.receive, receive: terms.give },
					},
				})),
				Option.orElse(() =>
					Option.map(proposal, (expected): TurnAttempt => ({
						kind: "propose-trade",
						expected,
						terms,
					})),
				),
			)
		: Option.none()

/** Clamps the given side of a starting trade to the cards this seat holds. */
const clampToHand = (terms: TradeTerms, hand: CardVector): TradeTerms => ({
	give: cardsOf(resource => Math.min(terms.give[resource], hand[resource])),
	receive: terms.receive,
})

/** A counter starts from the terms it answers, less the cards this seat does not hold. */
const startOf = (
	initial: Option.Option<TradeTerms>,
	{ counter, hand }: Pick<Props, "counter" | "hand">,
): TradeTerms =>
	initial.pipe(
		Option.orElse(() => Option.map(counter, ({ terms }) => terms)),
		Option.match({
			onNone: () => ({ give: noCards, receive: noCards }),
			onSome: terms => clampToHand(terms, hand),
		}),
	)

/**
 * One trade this seat is putting together, for the bank, a port or the table.
 * The consumer draws the opener and the builder. The draft is not keyed by the
 * view: that would remount the opener on every pushed view and drop its focus.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const TradeDraft = Html.component({
	name: "TradeDraft",
	props: TradeDraftProps,
	model: TradeDraftModel,
	message: TradeDraftMessage,
	events: TradeDraftEvents,
}).make({
	init: () => ({ opened: Option.none(), left: Option.none() }),
	onPropsChange: (props, previous) =>
		// oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
		props.at === previous.at ? undefined : TradeDraftMessage.ChangedView({ on: previous }),
	update: {
		ClickedOpen: ($, { key, terms, byKey }) =>
			$.evolve({
				opened: Option.some({ at: $.props.at, key, terms: startOf(terms, $.props), byKey }),
			}),
		ClickedAdd: ($, { side, resource }) =>
			$.model.opened.pipe(
				Option.filter(
					opened => opened.at === $.props.at && fits(opened.terms, $.props.hand, side, resource),
				),
				Option.match({
					onNone: () => $.model,
					onSome: opened =>
						$.evolve({
							opened: Option.some({
								...opened,
								terms: { ...opened.terms, [side]: addCard(resource)(opened.terms[side]) },
							}),
						}),
				}),
			),
		ClickedRemove: ($, { side, resource }) =>
			$.model.opened.pipe(
				Option.filter(opened => opened.at === $.props.at && opened.terms[side][resource] > 0),
				Option.match({
					onNone: () => $.model,
					onSome: opened =>
						$.evolve({
							opened: Option.some({
								...opened,
								terms: { ...opened.terms, [side]: takeCard(resource)(opened.terms[side]) },
							}),
						}),
				}),
			),
		ClickedBank: $ =>
			shown($.model, $.props).pipe(
				Option.flatMap(terms => exchangeOf(terms, $.props)),
				Option.match({
					onNone: () => $.model,
					onSome: attempt => $.emit(TradeDraftEvents.Submitted({ attempt })),
				}),
			),
		ClickedSend: $ =>
			shown($.model, $.props).pipe(
				Option.flatMap(terms => offerAttempt(terms, $.props)),
				Option.match({
					onNone: () => $.model,
					onSome: attempt => $.emit(TradeDraftEvents.Submitted({ attempt })),
				}),
			),
		ClickedCancel: $ => {
			const key = Option.match($.model.opened, {
				onNone: () => "default",
				onSome: opened => opened.key,
			})

			return $.evolve(putAway($.model, $.props)).run(focusOn(TradeOpener.at(key)))
		},
		ChangedView: ($, { on }) =>
			Option.isSome(shown($.model, on)) ? $.evolve(putAway($.model, on)) : $.model,
	},
	parts: (p, model) => {
		const { busy, hand } = p.props
		const terms = shown(model, p.props)

		/** What the builder shows: the open terms, or the last ones while it slides away. */
		const drawn = terms.pipe(
			Option.map(terms => ({ on: p.props, terms })),
			Option.orElse(() => model.left),
		)

		return p.child(Drawer, {
			props: sheetProps({
				id: "trade-builder",
				open: Option.isSome(terms),
				focusedBy: Option.exists(model.opened, ({ byKey }) => byKey) ? "keyboard" : "pointer",
			}),
			onEmit: sheetEvents(() => TradeDraftMessage.ClickedCancel()),
			parts: sheet => ({
				/** The terms entered so far, while the builder is open. */
				terms,
				sheet,
				drawn,
				/** How many cards the bank pays for the ones given, once they fit its rates. */
				bankOffer: Option.flatMap(drawn, ({ on, terms }) => bankOffer(terms, on)),
				open: p.part("button", b =>
					b
						.ref(TradeOpener.at("default"))
						.disabled(busy || totalOf(hand) === 0)
						.on("click", event =>
							TradeDraftMessage.ClickedOpen({
								key: "default",
								terms: Option.none(),
								byKey: isKeyPress(event),
							}),
						),
				),
				openWith: p.part("button", (b, key: string, initial: TradeTerms) =>
					b
						.ref(TradeOpener.at(key))
						.disabled(busy || totalOf(hand) === 0)
						.on("click", event =>
							TradeDraftMessage.ClickedOpen({
								key,
								terms: Option.some(initial),
								byKey: isKeyPress(event),
							}),
						),
				),
				/** Holds a card's buttons. A right click anywhere on it takes one back. */
				kind: p.part("div", (b, side: typeof TradeSide.Type, resource: Resource) =>
					b.on(
						"contextmenu",
						onRightClick({
							message: TradeDraftMessage.ClickedRemove({ side, resource }),
							busy: Option.exists(drawn, ({ on }) => on.busy),
						}),
						noMenu,
					),
				),
				add: p.part("button", (b, side: typeof TradeSide.Type, resource: Resource) =>
					b
						.disabled(
							!Option.exists(
								drawn,
								({ on, terms }) => !on.busy && fits(terms, on.hand, side, resource),
							),
						)
						.on("click", TradeDraftMessage.ClickedAdd({ side, resource })),
				),
				remove: p.part("button", (b, side: typeof TradeSide.Type, resource: Resource) =>
					b
						.disabled(Option.exists(drawn, ({ on }) => on.busy))
						.on("click", TradeDraftMessage.ClickedRemove({ side, resource })),
				),
				bank: p.part("button", b =>
					b
						.disabled(
							!Option.exists(
								drawn,
								({ on, terms }) => !on.busy && Option.isSome(exchangeOf(terms, on)),
							),
						)
						.on("click", TradeDraftMessage.ClickedBank()),
				),
				send: p.part("button", b =>
					b
						.disabled(
							!Option.exists(
								drawn,
								({ on, terms }) => !on.busy && Option.isSome(offerAttempt(terms, on)),
							),
						)
						.on("click", TradeDraftMessage.ClickedSend()),
				),
			}),
		})
	},
})

type TradeOptionsInput = {
	readonly turn: PlayerTurn
	readonly bank: CardVector
	readonly offer: Option.Option<TradeOffer>
}

/** What this seat may trade on the view shown, as the draft's props. */
export const tradeOptions = ({
	turn,
	offer,
	bank,
}: TradeOptionsInput): Pick<Props, "rates" | "maritime" | "bank" | "proposal" | "counter"> => ({
	bank,
	rates: turn.kind === "actions" ? Option.some(turn.rates) : Option.none(),
	maritime: turn.kind === "actions" ? turn.maritime : [],
	proposal:
		turn.kind === "actions"
			? turn.proposal
			: turn.kind === "offering"
				? turn.replace
				: Option.none(),
	counter:
		turn.kind === "responding"
			? Option.map(
					Option.all({ expected: turn.counter, offer }),
					({ expected, offer: { from, terms } }) => ({
						expected,
						from,
						terms: { give: terms.receive, receive: terms.give },
					}),
				)
			: Option.none(),
})
