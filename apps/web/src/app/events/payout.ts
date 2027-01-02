import type { LastAction, RoomStage } from "@settle/protocol"
import {
	BuildingCosts,
	type CardVector,
	DevelopmentCost,
	type PlayerView,
	type SeatId,
	terrainResource,
} from "@settle/game-engine"
import { type Board, type HexId, Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { cardsOf, noCards } from "../../lib/cards"

export type PlayStage = Exclude<RoomStage, { kind: "lobby" }>

/** One card a tile pays a seat for a building beside it. */
export type Payment = { readonly card: Resource; readonly hex: HexId; readonly seat: SeatId }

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

/** What the tiles owe the buildings beside them. */
const owedBy = (hexes: ReadonlyArray<Hex>, buildings: ReadonlyArray<Building>) =>
	Array.flatMap(hexes, ({ id, face, vertices }): ReadonlyArray<Payment> => {
		if (face.terrain === "desert") return []

		const card = terrainResource[face.terrain]
		const beside = Array.filter(buildings, ({ vertex }) => vertices.includes(vertex))

		return Array.flatMap(beside, ({ seat, cards }) =>
			Array.makeBy(cards, () => ({ card, hex: id, seat })),
		)
	})

/**
 * What the bank paid of what the tiles owe. It pays a resource in full, or what it has left to the
 * one seat owed any, or nobody, so the first cards of each kind are the ones it paid.
 */
const paidOf = (owed: ReadonlyArray<Payment>, paid: CardVector) =>
	Array.flatMap(Resource.literals, resource =>
		Array.take(
			Array.filter(owed, ({ card }) => card === resource),
			Math.max(0, paid[resource]),
		),
	)

type PaidInput = {
	readonly old: PlayStage
	readonly next: PlayStage
	/** The one move between the two views, when they are one version apart. */
	readonly action: Option.Option<LastAction>
	/** What the tiles owe for the move, if anything. */
	readonly owed: ReadonlyArray<Payment>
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
const paidUnseen = ({ old, next, owed, action }: PaidInput): CardVector => {
	const said = Option.flatMap(action, ({ exchange }) => exchange)

	if (Option.isSome(said))
		return cardsOf(resource => said.value.receive[resource] - said.value.give[resource])

	if (owed.length > 0)
		return cardsOf(resource => Array.filter(owed, ({ card }) => card === resource).length)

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
export const paidBetween = (input: PaidInput): CardVector =>
	Option.all([input.old.view.bank, input.next.view.bank]).pipe(
		Option.match({
			onNone: () => paidUnseen(input),
			onSome: ([before, after]) => cardsOf(resource => before[resource] - after[resource]),
		}),
	)

type OwedInput = Omit<PaidInput, "owed">

const owedBetween = ({ old, next, action }: OwedInput): ReadonlyArray<Payment> => {
	const { hexes } = next.board

	if (old.kind === "setup") {
		const standing = Array.map(old.view.settlements, ({ vertex }) => vertex)

		// Only a seat's second settlement pays.
		return owedBy(
			hexes,
			Array.filter(
				buildingsOf(next),
				({ vertex, seat }) =>
					!standing.includes(vertex) &&
					Array.some(old.view.settlements, held => held.seat === seat),
			),
		)
	}

	if (
		next.kind !== "playing" ||
		next.view.phase.kind !== "actions" ||
		!Option.exists(action, ({ kind }) => kind === "roll")
	)
		return []

	const [first, second] = next.view.phase.dice

	return owedBy(
		Array.filter(
			hexes,
			({ id, face }) =>
				"number" in face && face.number === first + second && id !== old.view.robber,
		),
		buildingsOf(next),
	)
}

type HandCount = { readonly id: SeatId; readonly handCount: number }

const handCounts = ({ view }: PlayStage): ReadonlyArray<HandCount> => view.seats

type YieldOfInput = {
	readonly before: Option.Option<RoomStage>
	readonly after: RoomStage
	/** The one move between the two views, when they are one version apart. */
	readonly action: Option.Option<LastAction>
}

/**
 * Every card the tiles paid between two views, for a roll or a second settlement in setup. Where it
 * does not add up to what each hand gained, as over views this tab skipped, there are none.
 */
export const yieldOf = ({ before, after, action }: YieldOfInput): ReadonlyArray<Payment> => {
	if (Option.isNone(before) || before.value.kind === "lobby" || after.kind === "lobby") return []

	const old = before.value
	const owed = owedBetween({ old, next: after, action })

	if (owed.length === 0) return []
	const paid = paidOf(owed, paidBetween({ old, next: after, action, owed }))

	const gains = Array.zipWith(handCounts(after), handCounts(old), (now, was) => ({
		id: now.id,
		count: now.handCount - was.handCount,
	}))

	return Array.every(
		gains,
		({ id, count }) => Array.filter(paid, ({ seat }) => seat === id).length === count,
	)
		? paid
		: []
}
