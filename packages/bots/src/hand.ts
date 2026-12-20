import { Resource } from "@settle/game-model"
import { Array, Option, Record } from "effect"

/** Cards by resource. */
export type Hand = Readonly<Record<Resource, number>>

export const none: Hand = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

export const total = (hand: Hand) => Array.reduce(Resource.literals, 0, (sum, r) => sum + hand[r])

/** Cards still missing to pay `cost` from a hand. */
export const deficit =
	(cost: Hand) =>
	(hand: Hand): number =>
		Array.reduce(Resource.literals, 0, (sum, r) => sum + Math.max(0, cost[r] - hand[r]))

export const covers =
	(cost: Hand) =>
	(hand: Hand): boolean =>
		deficit(cost)(hand) === 0

/** The resource of `cards` that are all of one kind, such as one side of a projected bank trade. */
export const resourceIn = (cards: Hand): Resource =>
	Option.getOrThrow(Array.findFirst(Resource.literals, r => cards[r] > 0))

/** A hand after paying `cost`. */
export const minus =
	(cost: Hand) =>
	(hand: Hand): Hand =>
		Record.map(hand, (count, r) => count - cost[r])

/** A hand after receiving `cards`. */
export const plus =
	(cards: Hand) =>
	(hand: Hand): Hand =>
		Record.map(hand, (count, r) => count + cards[r])

/** `cards` taken `count` times. */
export const times =
	(count: number) =>
	(cards: Hand): Hand =>
		Record.map(cards, each => each * count)
