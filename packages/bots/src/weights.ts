/**
 * Every tunable number the heuristics use, in one place. The bot is meant to
 * be sensible and readable; each weight says what it rewards. Values are in
 * victory points, and times in rounds of the table, unless one says otherwise.
 */
export const Weights = {
	/** Income: a plan further off than this many rounds counts as this far. */
	maxRounds: 40,
	/** Income: the least time for a plan the hand cannot pay for now. */
	minRounds: 0.3,
	/**
	 * Income: rounds each card counts for that the bank could bring now. So a seat's
	 * trade that brings it without the bank is worth more.
	 */
	bankTrade: 0.05,
	/** What one development card is worth when the bot compares incomes. */
	developmentPoints: 0.4,
	/**
	 * Plans: how many points an income twice as fast saves for each point still to
	 * make. At 0 a settlement counts for its point alone, wherever it stands.
	 */
	growth: 0.5,
	/** Plans: rounds added to every plan's time, so a small plan now does not always beat a big one soon. */
	patience: 0.5,
	/** Plans: what buying a development card is worth. */
	developmentValue: 0.7,
	/** Plans: a spot keeps this share of its value for each road it still needs, as others may take it. */
	roadRisk: 0.85,
	/** Plans: how many roads away the bot looks for a spot. */
	roadReach: 3,
	/** Purchases: how much the points its goal loses by waiting count against buying something else first. */
	delay: 1,
	/** Hands: how much the plans after the best one count. */
	laterPlans: 0.05,
	/** Hands: what each card counts for, beyond the plans it helps. */
	spareCard: 0.005,
	/**
	 * Awards: what taking Longest Road or Largest Army is worth: its two points,
	 * less the risk of losing them.
	 */
	awardValue: 1.6,
	/** Awards: how much more one is worth when a rival loses it. */
	awardTaken: 0.5,
	/** Awards: the most roads the bot plans at once to take Longest Road. */
	awardReach: 2,
	/** Awards: the most roads it looks for when Longest Road could win the game this turn. */
	winReach: 4,
	/** Awards: how much of Largest Army a development card counts for while one Knight is missing. */
	armyShare: 0.8,
	/** Hands: a seven takes half of a hand larger than this. */
	safeHand: 7,
	/** Hands: what each card a seven would take is worth, before the chance of one. */
	discarded: 0.1,
	/** Choices: a move within this share of the best one's score counts as equally good. */
	nearEqual: 0.03,
	/** Monopoly: cards it must bring when it does not pay for the goal at once. */
	monopolyMinimum: 4,
	/** Robber: any of the bot's own buildings on a hex makes the hex this much worse. */
	robberOwnPenalty: 1000,
	/** Robber: points a rival's hidden development card holds on average. */
	hiddenPoint: 0.2,
	/** Robber: what a steal that surely brings a card the goal lacks is worth. */
	stealWanted: 1,
	/** Trades with seats: the bot gives at most this many cards more than it receives. */
	tradeOverpay: 1,
	/** Trades with seats: no trade with a seat that shows this many points or more. Ten win. */
	tradePointsLimit: 8,
	/** Offers: the bot asks only while its goal lacks at most this many cards. */
	offerShortfall: 2,
	/**
	 * Offers: preference for giving two cards for one over giving one. Above any
	 * other difference between two offers, because the other seat rarely gains
	 * from a single card: bots took about 1 in 6 such offers, against 1 in 16.
	 */
	offerTwo: 20,
	/** Offers: how much a partner's own pips of the offered card count against offering it. */
	offerProduced: 0.5,
	/** Offers: preference for each spare copy of the card it gives. */
	offerSpare: 1,
} as const
