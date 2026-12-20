import {
	BankRates,
	bankPays,
	CardVector,
	MaritimeAttempt,
	PlayerTurn,
	ProposalContext,
	SeatId,
	TradeTerms,
	TurnAttempt,
	TurnToken,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { addCard, takeCard, cardsOf, covers, noCards, totalOf } from "../app/cards"
import { focusOn } from "../app/refs"

const TradeSide = Schema.Literals(["give", "receive"])

const TradeDraftMessage = UiSchema.TaggedEnum({
	ClickedOpen: {},
	ClickedAdd: { side: TradeSide, resource: Resource },
	ClickedRemove: { side: TradeSide, resource: Resource },
	ClickedBank: {},
	ClickedSend: { to: SeatId },
	ClickedCancel: {},
})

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
	/** The seats this seat may offer a trade, each with the token to send. */
	proposals: Schema.Array(ProposalContext),
	/** The offer this seat may answer with another, as this seat would give and receive. */
	counter: Schema.Option(Schema.Struct({ expected: TurnToken, to: SeatId, terms: TradeTerms })),
})

type Props = typeof TradeDraftProps.Type

const TradeDraftModel = Schema.Struct({
	opened: Schema.Option(Schema.Struct({ at: Schema.String, terms: TradeTerms })),
})

const TradeBuilder = Html.ref("TradeBuilder", "div")

const TradeOpener = Html.ref("TradeOpener", "button")

/** The terms entered on the view still shown, if any. */
const shown = (model: typeof TradeDraftModel.Type, { at }: Pick<Props, "at">) =>
	model.opened.pipe(
		Option.filter(opened => opened.at === at),
		Option.map(opened => opened.terms),
	)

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

/** The attempt that sends these terms to a seat: the answer to its offer, or a new offer. */
const offerTo = (
	terms: TradeTerms,
	to: SeatId,
	{ counter, proposals }: Pick<Props, "counter" | "proposals">,
): Option.Option<TurnAttempt> =>
	isComplete(terms)
		? counter.pipe(
				Option.filter(counter => counter.to === to),
				Option.map(({ expected }): TurnAttempt => ({ kind: "counter-trade", expected, terms })),
				Option.orElse(() =>
					Option.map(
						Array.findFirst(proposals, proposal => proposal.to === to),
						({ expected }): TurnAttempt => ({ kind: "propose-trade", expected, to, terms }),
					),
				),
			)
		: Option.none()

/** A counter starts from the offer it answers, less the cards this seat does not hold. */
const startOf = ({ counter, hand }: Pick<Props, "counter" | "hand">): TradeTerms =>
	Option.match(counter, {
		onNone: () => ({ give: noCards, receive: noCards }),
		onSome: ({ terms }) => ({
			give: cardsOf(resource => Math.min(terms.give[resource], hand[resource])),
			receive: terms.receive,
		}),
	})

/**
 * One trade this seat is putting together, for the bank, a port or a player.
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
	init: () => ({ opened: Option.none() }),
	update: {
		ClickedOpen: $ =>
			$.evolve({
				opened: Option.some({ at: $.props.at, terms: startOf($.props) }),
			}).run(focusOn(TradeBuilder)),
		ClickedAdd: ($, { side, resource }) =>
			shown($.model, $.props).pipe(
				Option.filter(terms => fits(terms, $.props.hand, side, resource)),
				Option.match({
					onNone: () => $.model,
					onSome: terms =>
						$.evolve({
							opened: Option.some({
								at: $.props.at,
								terms: { ...terms, [side]: addCard(resource)(terms[side]) },
							}),
						}),
				}),
			),
		ClickedRemove: ($, { side, resource }) =>
			shown($.model, $.props).pipe(
				Option.filter(terms => terms[side][resource] > 0),
				Option.match({
					onNone: () => $.model,
					onSome: terms =>
						$.evolve({
							opened: Option.some({
								at: $.props.at,
								terms: { ...terms, [side]: takeCard(resource)(terms[side]) },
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
		ClickedSend: ($, { to }) =>
			shown($.model, $.props).pipe(
				Option.flatMap(terms => offerTo(terms, to, $.props)),
				Option.match({
					onNone: () => $.model,
					onSome: attempt => $.emit(TradeDraftEvents.Submitted({ attempt })),
				}),
			),
		ClickedCancel: $ => $.evolve({ opened: Option.none() }).run(focusOn(TradeOpener)),
	},
	subscriptions: ({ model, props }) => [
		Option.isSome(shown(model, props)) &&
			HtmlSubscription.shortcuts([{ key: "Escape", message: TradeDraftMessage.ClickedCancel() }]),
	],
	parts: (p, model) => {
		const { busy, hand } = p.props
		const terms = shown(model, p.props)

		return {
			/** The terms entered so far, while the builder is open. */
			terms,
			/** How many cards the bank pays for the ones given, once they fit its rates. */
			bankOffer: Option.flatMap(terms, terms => bankOffer(terms, p.props)),
			open: p.part("button", b =>
				b
					.ref(TradeOpener)
					.disabled(busy || totalOf(hand) === 0)
					.on("click", TradeDraftMessage.ClickedOpen()),
			),
			builder: p.part("div", b => b.ref(TradeBuilder).attr("tabindex", String(-1))),
			add: p.part("button", (b, side: typeof TradeSide.Type, resource: Resource) =>
				b
					.disabled(busy || !Option.exists(terms, terms => fits(terms, hand, side, resource)))
					.on("click", TradeDraftMessage.ClickedAdd({ side, resource })),
			),
			remove: p.part("button", (b, side: typeof TradeSide.Type, resource: Resource) =>
				b.disabled(busy).on("click", TradeDraftMessage.ClickedRemove({ side, resource })),
			),
			bank: p.part("button", b =>
				b
					.disabled(
						busy ||
							terms.pipe(
								Option.flatMap(terms => exchangeOf(terms, p.props)),
								Option.isNone,
							),
					)
					.on("click", TradeDraftMessage.ClickedBank()),
			),
			send: p.part("button", (b, to: SeatId) =>
				b
					.disabled(
						busy ||
							terms.pipe(
								Option.flatMap(terms => offerTo(terms, to, p.props)),
								Option.isNone,
							),
					)
					.on("click", TradeDraftMessage.ClickedSend({ to })),
			),
			cancel: p.part("button", b => b.on("click", TradeDraftMessage.ClickedCancel())),
		}
	},
})

/** What this seat may trade on the view shown, as the draft's props. */
export const tradeOptions = ({
	turn,
	offer,
	bank,
}: {
	readonly turn: PlayerTurn
	readonly bank: CardVector
	readonly offer: Option.Option<{ readonly from: SeatId; readonly terms: TradeTerms }>
}): Pick<Props, "rates" | "maritime" | "bank" | "proposals" | "counter"> => ({
	bank,
	rates: turn.kind === "actions" ? Option.some(turn.rates) : Option.none(),
	maritime: turn.kind === "actions" ? turn.maritime : [],
	proposals: turn.kind === "actions" || turn.kind === "proposing" ? turn.proposals : [],
	counter:
		turn.kind === "responding"
			? Option.map(
					Option.all({ expected: turn.counter, offer }),
					({ expected, offer: { from, terms } }) => ({
						expected,
						to: from,
						terms: { give: terms.receive, receive: terms.give },
					}),
				)
			: Option.none(),
})
