import { Schema } from "effect"

/** The least and most a table may choose for each rule that has a number. */
export const ruleLimits = {
	/** Every seat starts with 2 points. Buildings alone give 13, so 14 stays within reach. */
	pointsToWin: { minimum: 3, maximum: 14 },
	/** There are 19 cards of each resource, so nobody can hold all of one through a seven. */
	cardLimit: { minimum: 5, maximum: 18 },
} as const

/** The rules a table chooses before its game. They stay as they are until the game ends. */
export const GameRules = Schema.Struct({
	pointsToWin: Schema.Int.check(Schema.isBetween(ruleLimits.pointsToWin)),
	/** The most cards a seat may hold through a seven. With more it discards half. */
	cardLimit: Schema.Int.check(Schema.isBetween(ruleLimits.cardLimit)),
	/** Whether the robber keeps off every hex of a seat that shows fewer than {@link friendlyPoints}. */
	friendlyRobber: Schema.Boolean,
	/** Whether the views leave out how many resource and development cards the bank holds. */
	bankHidden: Schema.Boolean,
})

export type GameRules = typeof GameRules.Type

/** The usual game. */
export const standardRules: GameRules = {
	pointsToWin: 10,
	cardLimit: 7,
	friendlyRobber: false,
	bankHidden: false,
}

/** The points a seat must show before a friendly robber comes to its hexes. */
export const friendlyPoints = 3

type SparedInput = {
	readonly rules: Pick<GameRules, "friendlyRobber">
	/** What the seat shows. Counting its hidden cards would give them away. */
	readonly points: number
}

/** Whether the rules keep the robber off the hexes of a seat that shows `points`. */
export const spared = ({ rules, points }: SparedInput) =>
	rules.friendlyRobber && points < friendlyPoints
