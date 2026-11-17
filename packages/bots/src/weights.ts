import type { Resource } from "@settle/game-model"

/**
 * Every tunable number the heuristics use, in one place. The bot is meant to
 * be sensible and readable, not strong; each weight says what it rewards.
 */
export const Weights = {
	/**
	 * Placement: value of one pip of production. A pip is one of the 36 dice
	 * outcomes, so a 6 or 8 hex is worth 5 and a 2 or 12 hex is worth 1.
	 */
	pip: 1,
	/** Placement: bonus for each distinct resource a vertex produces. */
	diversity: 1.5,
	/** Placement: extra value per pip of a resource the seat does not yet produce. */
	newResource: 0.5,
	/** Placement: bonus for a vertex on a 2:1 port. */
	specificPort: 1.5,
	/** Placement: bonus for a vertex on a 3:1 port. */
	genericPort: 1,
	/**
	 * Roads: value of an open settlement spot falls by this factor for each
	 * further vertex a road still has to travel to reach it.
	 */
	roadDecay: 0.5,
	/** Roads: how many vertices beyond a road's endpoints the bot looks for open spots. */
	roadReach: 2,
	/** Robber: production lost per pip, by building kind. */
	robberSettlement: 1,
	robberCity: 2,
	/** Robber: any of the bot's own buildings on a hex makes the hex this much worse. */
	robberOwnPenalty: 1000,
	/** Robber: an opponent's blocked production is scaled by `1 + this × their public points`. */
	robberLeader: 0.25,
	/** Robber: bonus when the hex lets the bot steal from someone holding cards. */
	robberSteal: 1,
	/** Monopoly: play only when opponents hold at least this many of the resource. */
	monopolyMinimum: 4,
	/** Monopoly: opponents' holding of a resource the goal still lacks counts this many times. */
	monopolyNeed: 2,
	/** Maritime: trade when the hand holds more than this many cards, even short of a goal. */
	crowdedHand: 7,
} as const

/**
 * The cards the bot keeps before it trades with the bank: the largest amount
 * of each resource any build needs (settlement, city, development card, road).
 * Only cards above this reserve are traded away, and the bot only receives a
 * resource while it holds less than its goal needs, which never exceeds the
 * reserve. So a received card is never traded back and every turn ends.
 */
export const reserve: Readonly<Record<Resource, number>> = {
	brick: 1,
	lumber: 1,
	wool: 1,
	grain: 2,
	ore: 3,
}
