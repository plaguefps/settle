import type { Html } from "effect/ui/html"
import {
	BuildingCosts,
	type CardVector,
	DevelopmentCost,
	type PlayerTurn,
	type PlayerView,
	type PublicSeat,
} from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Order } from "effect"
import { covers } from "../app/cards"
import { Message } from "../app/message"
import { ActionPanel, PieceButton, RollButton, VictimButton } from "../app/refs"
import { pointsOf, type Screen } from "../app/screen"
import { formatCount } from "../app/wording"
import { cn } from "../cn"
import { action, focusRing, tightRing } from "./styles"
import { offerPanel, tradeBuilder } from "./trade"
import { TradeDraft, tradeOptions } from "./trade-draft"

type ActionsTurn = Extract<PlayerTurn, { kind: "actions" }>

const pieces = [
	{ kind: "road", name: "Road", supply: "roads" },
	{ kind: "settlement", name: "Settlement", supply: "settlements" },
	{ kind: "city", name: "City", supply: "cities" },
] as const

/** A cost as a short list. A single card needs no number. */
const costText = (cost: CardVector) =>
	Array.join(
		Array.map(
			Array.filter(Resource.literals, resource => cost[resource] > 0),
			resource => (cost[resource] === 1 ? resource : `${cost[resource]} ${resource}`),
		),
		", ",
	)

/** A purchase: what it is on the left, and its cost, or why it cannot be bought, on the right. */
const purchase = cn("flex items-center justify-between gap-3 text-left")

const purchaseNote = cn("text-right text-12 font-normal")

const pieceButtons = ({
	turn,
	view,
	screen,
	h,
}: {
	readonly turn: ActionsTurn
	readonly view: PlayerView
	readonly screen: Screen
	readonly h: Html.H<Message>
}) =>
	Array.map(pieces, ({ kind, name, supply }) => {
		const chosen = Option.contains(screen.ui.buildKind, kind)
		const buildable = Array.some(turn.builds, ({ target }) => target.kind === kind)
		const cost = BuildingCosts[kind]

		const left = Array.findFirst(view.seats, ({ id }) => id === view.own.id).pipe(
			Option.match({ onNone: () => 0, onSome: seat => seat.supply[supply] }),
		)

		return h.button
			.key(kind)
			.ref(PieceButton.at(kind))
			.id(`build-${kind}`)
			.attr("type", "button")
			.attr("aria-pressed", chosen ? "true" : "false")
			.class(cn(action({ tone: chosen ? "pressed" : "plain" }), purchase))
			.disabled(screen.busy || !buildable)
			.on("click", Message.ClickedPiece({ kind }))
			.children(
				h.span.children(name),
				h.span
					.class(purchaseNote)
					.children(
						chosen
							? "press again to cancel"
							: buildable || !covers(cost)(view.own.hand)
								? costText(cost)
								: left === 0
									? "none left"
									: "no place to build",
					),
			)
	})

const buyButton = ({
	turn,
	view,
	screen,
	h,
}: {
	readonly turn: ActionsTurn
	readonly view: PlayerView
	readonly screen: Screen
	readonly h: Html.H<Message>
}) => {
	const button = h.button
		.id("buy-development")
		.attr("type", "button")
		.class(cn(action(), purchase))
		.children(
			h.span.children("Development card"),
			h.span
				.class(purchaseNote)
				.children(view.deck === 0 ? "none left" : costText(DevelopmentCost)),
		)

	return Option.match(turn.buy, {
		onNone: () => button.disabled(true),
		onSome: attempt => button.disabled(screen.busy).on("click", Message.AttemptedTurn({ attempt })),
	})
}

/** The final points, best first, and the way to the next game. */
const result = (view: PlayerView, h: Html.H<Message>) => {
	const isWinner = ({ id }: PublicSeat) => Option.exists(view.winner, ({ seat }) => seat === id)

	const standing = Array.sort(
		view.seats,
		Order.combine(
			Order.mapInput(Order.flip(Order.Boolean), isWinner),
			Order.mapInput(Order.flip(Order.Number), pointsOf(view)),
		),
	)

	return [
		h.h2.class(cn("text-15 font-semibold")).children("Final score"),
		h.ol
			.attr("data-slot", "score")
			.class(cn("grid gap-1"))
			.children(
				Array.map(standing, seat =>
					h.li
						.class(cn("flex justify-between first:font-bold"))
						.children(
							h.span.children(
								seat.id === view.own.id ? `Seat ${seat.id} (you)` : `Seat ${seat.id}`,
							),
							h.span.class(cn("tabular-nums")).children(formatCount("point")(pointsOf(view)(seat))),
						),
				),
			),
		h.a
			.id("play-again")
			.attr("href", "/")
			.class(cn(action({ tone: "primary" }), focusRing, "grid place-items-center"))
			.children("Start a new room"),
	]
}

/**
 * Everything this seat may do now, as buttons, and nothing else: on another
 * seat's turn the panel holds at most a trade. The trade builder and an offer
 * take the panel over while they are open.
 */
export const actionPanel = ({
	screen,
	view,
	h,
}: {
	readonly screen: Screen
	readonly view: PlayerView
	readonly h: Html.H<Message>
}) => {
	const { at, busy } = screen
	const { turn } = view
	const offer = view.phase.kind === "actions" ? view.phase.offer : Option.none()
	const options = tradeOptions({ turn, offer, bank: view.bank })

	return TradeDraft(h, {
		props: { at, busy, hand: view.own.hand, ...options },
		onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
		view: draft => {
			const trade = () =>
				draft
					.open(h.button.id("trade-open").attr("type", "button").class(action()))
					.children("Trade")

			const contents = () => {
				if (Option.isSome(draft.terms))
					return [tradeBuilder({ draft, hand: view.own.hand, ...options, h })]

				switch (turn.kind) {
					case "awaiting-roll":
						return [
							h.button
								.ref(RollButton)
								.id("roll")
								.attr("type", "button")
								.class(action({ tone: "primary" }))
								.disabled(busy)
								.on("click", Message.AttemptedTurn({ attempt: turn.roll }))
								.children("Roll dice"),
						]
					case "actions":
						return [
							...pieceButtons({ turn, view, screen, h }),
							buyButton({ turn, view, screen, h }),
							trade(),
							h.button
								.id("end-turn")
								.attr("type", "button")
								.class(action({ tone: "primary" }))
								.disabled(busy)
								.on("click", Message.AttemptedTurn({ attempt: turn.endTurn }))
								.children("End turn"),
						]
					case "proposing":
						return turn.proposals.length === 0 ? [] : [trade()]
					case "responding":
					case "offering":
						return Option.match(offer, {
							onNone: () => [],
							onSome: offer => [offerPanel({ offer, turn, draft, busy, h })],
						})
					case "choosing-victim":
						return Array.map(turn.choices, (attempt, index) =>
							h.button
								.key(attempt.victim)
								.ref(VictimButton.at(index))
								.id(`victim-${index}`)
								.attr("type", "button")
								.class(action())
								.disabled(busy)
								.on("click", Message.AttemptedTurn({ attempt }))
								.children(
									Option.match(
										Array.findFirst(view.seats, seat => seat.id === attempt.victim),
										{
											onNone: () => `Seat ${attempt.victim}`,
											onSome: ({ handCount }) =>
												`Seat ${attempt.victim}, ${formatCount("card")(handCount)}`,
										},
									),
								),
						)
					default:
						return view.phase.kind === "terminal" ? result(view, h) : []
				}
			}

			return h.div
				.ref(ActionPanel)
				.id("actions")
				.attr("role", "group")
				.attr("aria-label", "Actions")
				.attr("tabindex", String(-1))
				.class(cn(tightRing, "grid gap-2 rounded-md empty:hidden"))
				.children(...contents())
		},
	})
}
