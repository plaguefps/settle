import type { LastAction, RoomStage } from "@settle/protocol"
import {
	BuildingCosts,
	type CardVector,
	DevelopmentCard,
	DevelopmentCost,
	type PlayerView,
	SeatId,
	terrainResource,
} from "@settle/game-engine"
import { type Board, HexId, Resource } from "@settle/game-model"
import { Array, Equal, Option, Schema } from "effect"
import { cardsOf, noCards } from "../../lib/cards"
import { boughtCard, offerOf, tradeOf } from "./log"

/** Where a card leaves from or lands. */
export const Spot = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("hex"), hex: HexId }),
	Schema.Struct({ kind: Schema.Literal("seat"), seat: SeatId }),
	Schema.Struct({ kind: Schema.Literal("bank") }),
	Schema.Struct({ kind: Schema.Literal("deck") }),
])

export type Spot = typeof Spot.Type

const DrawnCard = Schema.Literals([...DevelopmentCard.literals, "unknown-development"])

export const AwardCard = Schema.Literals(["longest-road", "largest-army"])

export type AwardCard = typeof AwardCard.Type

/** What flies: a resource or a development card, one this seat may not know, or the plaque of an award. */
export const FlightCard = Schema.Literals([
	...Resource.literals,
	"unknown",
	...DrawnCard.literals,
	...AwardCard.literals,
])

export type FlightCard = typeof FlightCard.Type

/** Whether a card is a development card, which has its own back and its own count. */
export const isDevelopment = Schema.is(DrawnCard)

/** Whether it is the plaque of an award, which no hand or count holds. */
export const isAward = Schema.is(AwardCard)

/** One card on its way over the table. Until it lands, the counts at its end leave it out. */
export const Flight = Schema.Struct({
	id: Schema.String,
	card: FlightCard,
	from: Spot,
	to: Spot,
	/** Milliseconds it waits before it leaves, so cards go one after another. */
	wait: Schema.Int,
	/** Whether it crosses the table face down, as a stolen card does. */
	faceDown: Schema.Boolean,
})

export type Flight = typeof Flight.Type

type Route = Pick<Flight, "card" | "from" | "to">

/** The dice land and the tiles light up before their cards rise. */
const afterDice = 260

/** A settlement comes down on its corner before its tiles pay for it. */
const afterLanding = 300

/** Cards leave this far apart, or closer when there are many, so a rich roll takes no longer. */
const apart = 70

const longestWait = 420

/** The bank answers a trade once the cards it is paid with are on their way. */
const afterPayment = 200

type Leaving = Omit<Flight, "id">

/** Sends `routes` off one after another, the first of them `after` milliseconds from now. */
const inTurn =
	(after: number) =>
	(routes: ReadonlyArray<Route>): ReadonlyArray<Leaving> => {
		const gap = Math.min(apart, longestWait / routes.length)

		return Array.map(routes, (route, index) => ({
			...route,
			faceDown: false,
			wait: Math.round(after + index * gap),
		}))
	}

const faceDown = (leaving: ReadonlyArray<Leaving>) =>
	Array.map(leaving, card => ({ ...card, faceDown: true }))

type PlayStage = Exclude<RoomStage, { kind: "lobby" }>

type Building = {
	readonly vertex: Board["vertices"][number]["id"]
	readonly seat: SeatId
	readonly cards: number
}

const buildingsOf = (stage: PlayStage): ReadonlyArray<Building> =>
	stage.kind === "setup"
		? Array.map(stage.view.settlements, piece => ({ ...piece, cards: 1 }))
		: Array.map(stage.view.buildings, piece => ({
				...piece,
				cards: piece.kind === "city" ? 2 : 1,
			}))

type Hex = Board["hexes"][number]

const claimsOn = (hexes: ReadonlyArray<Hex>, buildings: ReadonlyArray<Building>) =>
	Array.flatMap(hexes, ({ id, face, vertices }): ReadonlyArray<Route> => {
		if (face.terrain === "desert") return []

		const card = terrainResource[face.terrain]
		const beside = Array.filter(buildings, ({ vertex }) => vertices.includes(vertex))

		return Array.flatMap(beside, ({ seat, cards }) =>
			Array.makeBy(cards, () => ({
				card,
				from: { kind: "hex" as const, hex: id },
				to: { kind: "seat" as const, seat },
			})),
		)
	})

/**
 * What the bank paid of what the tiles owe. It pays a resource in full, or what it has left to the
 * one seat owed any, or nobody, so the first cards of each kind are the ones it paid.
 */
const paidOf = (claims: ReadonlyArray<Route>, paid: CardVector) =>
	Array.flatMap(Resource.literals, resource =>
		Array.take(
			Array.filter(claims, ({ card }) => card === resource),
			Math.max(0, paid[resource]),
		),
	)

const bankSpot: Spot = { kind: "bank" }

const deckSpot: Spot = { kind: "deck" }

const seatSpot = (seat: SeatId): Spot => ({ kind: "seat", seat })

type CarryInput = { readonly from: Spot; readonly to: Spot }

/** A route for each of `cards`. Counts below zero carry nothing. */
const carry =
	({ from, to }: CarryInput) =>
	(cards: CardVector): ReadonlyArray<Route> =>
		Array.flatMap(Resource.literals, card =>
			// `Array.replicate` makes one at least.
			cards[card] > 0 ? Array.replicate({ card, from, to }, cards[card]) : [],
		)

type FlightsOfInput = {
	readonly before: Option.Option<RoomStage>
	readonly after: RoomStage
	/** The one move between the two views, when they are one version apart. */
	readonly action: Option.Option<LastAction>
	readonly version: number
}

const rolledIn = (stage: PlayStage, action: Option.Option<LastAction>) =>
	stage.kind === "playing" &&
	stage.view.phase.kind === "actions" &&
	Option.exists(action, ({ kind }) => kind === "roll")
		? Option.some(stage.view.phase.dice[0] + stage.view.phase.dice[1])
		: Option.none()

type PlayingStage = Extract<RoomStage, { kind: "playing" }>

type TakenInput = {
	readonly old: PlayingStage
	readonly next: PlayingStage
	/** Who took them. For a Monopoly, it names the resource. */
	readonly action: LastAction
}

/**
 * The cards one player took out of the others' hands, by a theft or a Monopoly. Every seat sees how
 * many moved. A Monopoly names its resource to all, and a stolen card shows only in a hand that
 * gained or lost it.
 */
const taken = ({ old, next, action }: TakenInput): ReadonlyArray<ReadonlyArray<Route>> => {
	const card = action.resource.pipe(
		Option.orElse(() =>
			Array.findFirst(
				Resource.literals,
				resource => old.view.own.hand[resource] !== next.view.own.hand[resource],
			),
		),
		Option.getOrElse(() => "unknown" as const),
	)

	const taker = action.seat

	return Array.map(next.view.seats, ({ id, handCount }) => {
		const lost = Option.match(
			Array.findFirst(old.view.seats, seat => seat.id === id),
			{ onNone: () => 0, onSome: seat => seat.handCount - handCount },
		)

		return id === taker || lost <= 0
			? []
			: Array.replicate({ card, from: seatSpot(id), to: seatSpot(taker) }, lost)
	})
}

type DrawnInput = {
	readonly old: PlayerView
	readonly next: PlayerView
	readonly buyer: SeatId
}

/** The card a player bought, off the pile. Only the buyer may know which it is. */
const drawn = ({ old, next, buyer }: DrawnInput): Route => ({
	card: Option.getOrElse(
		buyer === next.own.id ? boughtCard(old, next) : Option.none(),
		() => "unknown-development" as const,
	),
	from: deckSpot,
	to: seatSpot(buyer),
})

const awardKeys = [
	{ card: "longest-road", key: "longestRoad" },
	{ card: "largest-army", key: "largestArmy" },
] as const

type PlaquesInput = Pick<TakenInput, "old" | "next">

/** The awards that changed hands. One that nobody holds lies by the bank. */
const plaques = ({ old, next }: PlaquesInput): ReadonlyArray<Route> =>
	Array.flatMap(awardKeys, ({ card, key }) => {
		const holder = (stage: PlayingStage) =>
			Option.map(
				Array.findFirst(stage.view.seats, seat => seat[key]),
				({ id }) => id,
			)

		const spotOf = Option.match({ onNone: () => bankSpot, onSome: seatSpot })
		const [from, to] = [holder(old), holder(next)]

		return Equal.equals(from, to) ? [] : [{ card, from: spotOf(from), to: spotOf(to) }]
	})

type ExchangedInput = {
	readonly old: PlayingStage
	readonly next: PlayingStage
	readonly action: LastAction
	/** What the bank paid, below zero where it was paid. */
	readonly paid: CardVector
}

type PaidInput = Pick<FlightsOfInput, "action"> & {
	readonly old: PlayStage
	readonly next: PlayStage
	/** What the tiles owe for the move, if anything. */
	readonly claims: ReadonlyArray<Route>
}

/** What a player paid for the pieces that `next` has and `old` does not. */
const builtFor = (old: PlayerView, next: PlayerView): CardVector => {
	const cities = (view: PlayerView) =>
		Array.filter(view.buildings, ({ kind }) => kind === "city").length

	const built =
		next.roads.length > old.roads.length
			? "road"
			: cities(next) > cities(old)
				? "city"
				: "settlement"

	return BuildingCosts[built]
}

/**
 * What a hidden bank paid, below zero where it was paid, from what every seat sees: what the move
 * itself says it gave and took, the price of a purchase, and the cards the tiles owe for a second
 * settlement, which the bank can always pay.
 */
const paidUnseen = ({ old, next, claims, action }: PaidInput): CardVector => {
	const said = Option.flatMap(action, ({ exchange }) => exchange)

	if (Option.isSome(said))
		return cardsOf(resource => said.value.receive[resource] - said.value.give[resource])

	if (claims.length > 0)
		return cardsOf(resource => Array.filter(claims, ({ card }) => card === resource).length)

	if (Option.isNone(action) || old.kind !== "playing" || next.kind !== "playing") return noCards

	switch (action.value.kind) {
		case "build": {
			const cost = builtFor(old.view, next.view)

			return cardsOf(resource => -cost[resource])
		}

		case "buy-development":
			return cardsOf(resource => -DevelopmentCost[resource])
		default:
			return noCards
	}
}

/** What the bank paid between two views, below zero where it was paid. */
const paidBetween = (input: PaidInput): CardVector =>
	Option.all([input.old.view.bank, input.next.view.bank]).pipe(
		Option.match({
			onNone: () => paidUnseen(input),
			onSome: ([before, after]) => cardsOf(resource => before[resource] - after[resource]),
		}),
	)

/** The cards a player's move sent to or from the bank, or from one player to another. */
const exchanged = ({ old, next, action, paid }: ExchangedInput): ReadonlyArray<Leaving> => {
	const seat = seatSpot(action.seat)
	const toBank = carry({ from: seat, to: bankSpot })(cardsOf(resource => -paid[resource]))

	switch (action.kind) {
		case "discard":
		case "build":
			return inTurn(0)(toBank)
		case "buy-development":
			return [
				...inTurn(0)(toBank),
				...faceDown(
					inTurn(afterPayment)([drawn({ old: old.view, next: next.view, buyer: action.seat })]),
				),
			]
		case "play-year-of-plenty":
			return inTurn(0)(carry({ from: bankSpot, to: seat })(paid))
		case "play-monopoly":
			// Every hand gives at once, and openly, for the resource was named aloud.
			return Array.flatMap(taken({ old, next, action }), inTurn(0))
		// The robber steals at once where there is nobody to choose between.
		case "move-robber":
		case "choose-victim":
		case "retry-theft":
			return faceDown(Array.flatMap(taken({ old, next, action }), inTurn(0)))
		case "maritime":
			return [
				...inTurn(0)(toBank),
				...inTurn(afterPayment)(carry({ from: bankSpot, to: seat })(paid)),
			]
		case "confirm-trade":
			return offerOf(old.view).pipe(
				Option.flatMap(offer => tradeOf(offer, action)),
				Option.match({
					onNone: () => [],
					// Both hands give at once.
					onSome: ({ partner, terms }) => [
						...inTurn(0)(carry({ from: seat, to: seatSpot(partner) })(terms.give)),
						...inTurn(0)(carry({ from: seatSpot(partner), to: seat })(terms.receive)),
					],
				}),
			)
		default:
			return []
	}
}

const leavingBetween = ({
	before,
	after,
	action,
}: Omit<FlightsOfInput, "version">): ReadonlyArray<Leaving> => {
	if (Option.isNone(before) || before.value.kind === "lobby" || after.kind === "lobby") return []

	const old = before.value
	const { hexes } = after.board

	if (old.kind === "setup") {
		const standing = Array.map(old.view.settlements, ({ vertex }) => vertex)

		// Only a seat's second settlement pays.
		const placed = Array.filter(
			buildingsOf(after),
			({ vertex, seat }) =>
				!standing.includes(vertex) && Array.some(old.view.settlements, held => held.seat === seat),
		)

		const claims = claimsOn(hexes, placed)

		return inTurn(afterLanding)(paidOf(claims, paidBetween({ old, next: after, action, claims })))
	}

	return Option.match(rolledIn(after, action), {
		onNone: () =>
			Option.match(action, {
				onNone: () => [],
				onSome: action =>
					after.kind === "playing"
						? [
								...exchanged({
									old,
									next: after,
									action,
									paid: paidBetween({
										old,
										next: after,
										action: Option.some(action),
										claims: [],
									}),
								}),
								...inTurn(afterLanding)(plaques({ old, next: after })),
							]
						: [],
			}),
		onSome: number => {
			const claims = claimsOn(
				Array.filter(
					hexes,
					({ id, face }) => "number" in face && face.number === number && id !== old.view.robber,
				),
				buildingsOf(after),
			)

			return inTurn(afterDice)(paidOf(claims, paidBetween({ old, next: after, action, claims })))
		},
	})
}

/**
 * The cards that changed hands between two views: what the tiles paid for a roll or a second
 * settlement in setup, what a player discarded or paid for what they built or bought, both sides of
 * a trade, and what a theft, a Monopoly or a Year of Plenty brought. An award that changed holders
 * goes with them.
 */
export const flightsOf = ({ version, ...change }: FlightsOfInput): ReadonlyArray<Flight> =>
	Array.map(leavingBetween(change), (leaving, index) => ({
		...leaving,
		id: `${version}-${index}`,
	}))

const countOf = (flights: ReadonlyArray<Flight>, resource: Resource) =>
	Array.filter(flights, ({ card }) => card === resource).length

/** The bank as its piles lie on the table: without the cards still on their way to it. */
export const landedBank =
	(flights: ReadonlyArray<Flight>) =>
	(bank: CardVector): CardVector => {
		const arriving = Array.filter(flights, ({ to }) => to.kind === "bank")

		return cardsOf(resource => Math.max(0, bank[resource] - countOf(arriving, resource)))
	}

type Arrivals = { readonly flights: ReadonlyArray<Flight>; readonly seat: SeatId }

/** The cards still on their way to a seat. */
export const arrivingAt = ({ flights, seat }: Arrivals) =>
	Array.filter(flights, ({ to }) => to.kind === "seat" && to.seat === seat)

/** The hand as it lies on the table: without the cards still in the air. */
export const landedHand =
	(arrivals: Arrivals) =>
	(hand: CardVector): CardVector => {
		const arriving = arrivingAt(arrivals)

		return cardsOf(resource => Math.max(0, hand[resource] - countOf(arriving, resource)))
	}
