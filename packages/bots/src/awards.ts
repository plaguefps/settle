import type { Reading } from "./board"
import type { PlayerView } from "@settle/game-engine"
import type { EdgeId } from "@settle/game-model"
import { Array, Option } from "effect"
import { Weights } from "./weights"

/**
 * What Longest Road and Largest Army would take and bring, from the public road
 * lengths and played Knights.
 */

/** The seats of a view that the bot does not play, and the one it does. */
const sides = (view: PlayerView) => ({
	own: Array.findFirst(view.seats, ({ id }) => id === view.own.id),
	rivals: Array.filter(view.seats, ({ id }) => id !== view.own.id),
})

/** What taking an award is worth: more when a rival loses it. */
const taking = (fromRival: boolean) =>
	Weights.awardValue * (1 + (fromRival ? Weights.awardTaken : 0))

type LongestRoadInput = {
	readonly view: PlayerView
	readonly board: Reading
	readonly most: number
}

type RoadExtension = {
	readonly path: ReadonlyArray<EdgeId>
	readonly value: number
}

/**
 * The roads that take Longest Road, when at most `most` do, and what that is
 * worth. None while the bot holds it.
 */
export const longestRoad = ({
	view,
	board,
	most,
}: LongestRoadInput): Option.Option<RoadExtension> => {
	const { own, rivals } = sides(view)

	return own.pipe(
		Option.filter(seat => !seat.longestRoad),
		Option.flatMap(({ supply }) => {
			const longest = Math.max(4, ...Array.map(rivals, ({ roadLength }) => roadLength))

			return board.extension(longest + 1, Math.min(supply.roads, most))
		}),
		Option.map(path => ({
			path,
			value: taking(Array.some(rivals, rival => rival.longestRoad)),
		})),
	)
}

/** Knights the bot must still play to take Largest Army. None while it holds it. */
export const knightsToArmy = (view: PlayerView): Option.Option<number> => {
	const { own, rivals } = sides(view)

	return own.pipe(
		Option.filter(seat => !seat.largestArmy),
		Option.map(
			({ playedKnights }) =>
				Math.max(3, ...Array.map(rivals, rival => rival.playedKnights + 1)) - playedKnights,
		),
	)
}

/**
 * What one more development card brings toward Largest Army: a share of the
 * award for each Knight the bot still lacks, those in its hand counted.
 */
export const armyShare = (view: PlayerView): number => {
	const { ready, new: fresh } = view.own.development
	const inHand = Array.filter([...ready, ...fresh], card => card === "knight").length
	const award = taking(Array.some(sides(view).rivals, ({ largestArmy }) => largestArmy))

	return knightsToArmy(view).pipe(
		Option.filter(knights => knights > inHand),
		Option.match({
			onNone: () => 0,
			onSome: knights => (Weights.armyShare * award) / (knights - inHand),
		}),
	)
}
