import type { PlayingBotView } from "./view"
import {
	BuildingCosts,
	DevelopmentCost,
	type BuildAttempt,
	type CardVector,
	type PlayerTurn,
	type SeatId,
	type TurnAttempt,
} from "@settle/game-engine"
import { Resource, type HexId, type VertexId } from "@settle/game-model"
import { Array, HashSet, Match, Option, pipe } from "effect"
import { best, pips } from "./board"
import {
	type BuildKind,
	type Context,
	contextOf,
	covers,
	deficit,
	type Goal,
	goalCost,
	type Hand,
	minus,
	nearestGoal,
	ownBuildings,
	plus,
	publicSeat,
	total,
} from "./goal"
import { agrees, chooseOffer } from "./trade"
import { Weights, reserve } from "./weights"

type Actions = Extract<PlayerTurn, { kind: "actions" }>

type Responding = Extract<PlayerTurn, { kind: "responding" }>

/** True when the robber blocks a producing hex where the bot has a building. */
const robberOnOwnHex = (context: Context) =>
	Option.match(context.score.hex(context.view.robber), {
		onNone: () => false,
		onSome: hex =>
			pips(hex.face) > 0 &&
			Array.some(ownBuildings(context), building => hex.vertices.includes(building.vertex)),
	})

/**
 * The goal the bot saves for on its own turn: the nearest of `goalsOf`. A goal
 * the hand already covers but the engine offers no build for is blocked and
 * skipped. With none left it saves for a development card while the deck lasts.
 */
const chooseGoal = (context: Context, turn: Actions): Option.Option<Goal> => {
	const { hand } = context

	const offered = (goal: Goal) =>
		goal === "development"
			? Option.isSome(turn.buy)
			: Array.some(turn.builds, build => build.target.kind === goal)

	const open = (goal: Goal) => !covers(goalCost[goal])(hand) || offered(goal)

	return nearestGoal({ hand, goals: Array.filter(context.goals, open) })
}

/**
 * Picks a build. Cities come first, by the production they double; then
 * settlements, by `vertexValue`. A road is built when it leads somewhere
 * (`roadValue` > 0) and either the goal is a road or the hand still holds
 * another road's brick and lumber after paying.
 */
const chooseBuild = (
	context: Context,
	turn: Actions,
	goal: Option.Option<Goal>,
): Option.Option<TurnAttempt> => {
	const { score } = context

	const cityValue = (vertex: VertexId) =>
		Array.reduce(score.hexesAt(vertex), 0, (sum, hex) => sum + pips(hex.face))

	const value = (build: BuildAttempt) =>
		Match.value(build.target).pipe(
			Match.discriminatorsExhaustive("kind")({
				city: target => cityValue(target.vertex),
				settlement: target => score.vertexValue(target.vertex),
				road: target => score.roadValue(target.edge),
			}),
		)

	const ofKind = (kind: BuildKind) => Array.filter(turn.builds, build => build.target.kind === kind)
	const spare = pipe(context.hand, minus(BuildingCosts.road), covers(BuildingCosts.road))
	const roadWanted = Option.contains(goal, "road") || spare

	return Option.firstSomeOf<TurnAttempt>([
		best(ofKind("city"), value),
		best(ofKind("settlement"), value),
		roadWanted
			? best(
					Array.filter(ofKind("road"), build => value(build) > 0),
					value,
				)
			: Option.none(),
	])
}

/** Copies of each resource in the game; the bank holds whatever no hand holds. */
const copies = 19

/**
 * Picks a development card to play during actions, in this order: a Knight
 * when the robber blocks the bot's own hex; Year of Plenty when it brings the
 * goal closer; Monopoly when opponents hold at least
 * `Weights.monopolyMinimum` of a resource (the bank count and the bot's own
 * hand show how many they hold together); Road Building while two roads
 * remain in supply; otherwise any Knight.
 */
const choosePlay = (
	context: Context,
	turn: Actions,
	goal: Option.Option<Goal>,
): Option.Option<TurnAttempt> => {
	const { hand } = context
	const knight = Array.findFirst(turn.plays, play => play.kind === "play-knight")

	if (Option.isSome(knight) && robberOnOwnHex(context)) return knight

	const missing = (cards: Hand) =>
		Option.match(goal, { onNone: () => 0, onSome: g => deficit(goalCost[g])(cards) })

	const plenty = best(
		Array.getSomes(
			Array.map(turn.plays, play =>
				play.kind === "play-year-of-plenty" ? Option.some(play) : Option.none(),
			),
		),
		play => missing(hand) - missing(plus(play.cards)(hand)),
	)

	if (Option.isSome(plenty) && missing(plus(plenty.value.cards)(hand)) < missing(hand))
		return plenty

	/** Cards of `resource` the opponents hold together. */
	const held = (resource: Resource) => copies - context.view.bank[resource] - hand[resource]

	const needed = (resource: Resource) =>
		Option.match(goal, { onNone: () => false, onSome: g => hand[resource] < goalCost[g][resource] })

	const monopoly = best(
		Array.getSomes(
			Array.map(turn.plays, play =>
				play.kind === "play-monopoly" && held(play.resource) >= Weights.monopolyMinimum
					? Option.some(play)
					: Option.none(),
			),
		),
		play => held(play.resource) * (needed(play.resource) ? Weights.monopolyNeed : 1),
	)

	if (Option.isSome(monopoly)) return monopoly

	const roadBuilding = Array.findFirst(turn.plays, play => play.kind === "play-road-building")

	if (Option.isSome(roadBuilding) && context.supply.roads >= 2) return roadBuilding

	return knight
}

/** The resource on one side of a projected bank exchange, which holds exactly one. */
const soleResource = (cards: Hand) =>
	Option.getOrThrow(Array.findFirst(Resource.literals, resource => cards[resource] > 0))

/**
 * Trades with the bank toward the goal. It receives only a resource the goal
 * still lacks and gives only cards above `reserve`, preferring the resource
 * with the most to spare. It trades only when its spare cards can cover the
 * whole shortfall, or when the hand is crowded past `Weights.crowdedHand`.
 */
const chooseMaritime = (
	context: Context,
	turn: Actions,
	goal: Option.Option<Goal>,
): Option.Option<TurnAttempt> => {
	if (Option.isNone(goal)) return Option.none()
	const cost = goalCost[goal.value]
	const { hand } = context
	const shortfall = deficit(cost)(hand)

	if (shortfall === 0) return Option.none()
	const spare = (resource: Resource) => hand[resource] - reserve[resource]

	const trades = Array.reduce(
		Resource.literals,
		0,
		(sum, r) => sum + Math.max(0, Math.floor(spare(r) / turn.rates[r])),
	)

	if (trades < shortfall && total(hand) <= Weights.crowdedHand) return Option.none()

	const usable = Array.filter(turn.maritime, ({ terms }) => {
		const give = soleResource(terms.give)
		const receive = soleResource(terms.receive)

		return hand[receive] < cost[receive] && spare(give) >= turn.rates[give]
	})

	return best(
		usable,
		// The largest shortfall first, then the give with the most left over after paying.
		({ terms }) => {
			const give = soleResource(terms.give)
			const receive = soleResource(terms.receive)

			return 100 * (cost[receive] - hand[receive]) + spare(give) - turn.rates[give]
		},
	)
}

/** The bot's answer to the offer made to it: it accepts exactly what it agrees to, or declines. */
const answerOffer = (context: Context, turn: Responding): TurnAttempt => {
	const { phase } = context.view

	return turn.accept.pipe(
		Option.filter(
			() =>
				phase.kind === "actions" &&
				Option.exists(phase.offer, ({ from, terms }) =>
					agrees({ context, partner: from, give: terms.receive, receive: terms.give }),
				),
		),
		Option.getOrElse((): TurnAttempt => turn.close),
	)
}

/** One decision during the roller's actions. Ends the turn when nothing else applies. */
const decideActions = (context: Context, turn: Actions): TurnAttempt => {
	const goal = chooseGoal(context, turn)

	// Buy a development card only when paying for it leaves the goal no further away.
	const buyKeepsGoal = Option.match(goal, {
		onNone: () => true,
		onSome: g =>
			g === "development" ||
			pipe(context.hand, minus(DevelopmentCost), deficit(goalCost[g])) <=
				deficit(goalCost[g])(context.hand),
	})

	return Option.firstSomeOf<TurnAttempt>([
		choosePlay(context, turn, goal),
		chooseBuild(context, turn, goal),
		buyKeepsGoal ? turn.buy : Option.none(),
		chooseOffer({ context, goal, proposals: turn.proposals, rates: turn.rates }),
		chooseMaritime(context, turn, goal),
	]).pipe(Option.getOrElse((): TurnAttempt => turn.endTurn))
}

/**
 * Discards exactly `required` cards, one at a time from whatever it holds
 * most of; ties discard in `Resource` order.
 */
const discardCards = (hand: Hand, required: number): CardVector => {
	const cards = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

	for (let count = 0; count < required; count++) {
		const most = best(Resource.literals, resource => hand[resource] - cards[resource])

		// The engine never asks for more than half the hand; stop rather than overdraw.
		if (Option.isNone(most) || hand[most.value] - cards[most.value] <= 0) break
		cards[most.value]++
	}

	return cards
}

/**
 * Robber target: the hex that blocks the most opponent production, weighted
 * toward the leader by public points, plus a bonus when an opponent there
 * holds cards to steal. Each of the bot's own buildings on a hex costs
 * `Weights.robberOwnPenalty`, so its own hex is chosen only if every hex has one.
 */
const robberValue = (context: Context, id: HexId) =>
	Option.match(context.score.hex(id), {
		onNone: () => -Infinity,
		onSome: hex => {
			const here = Array.filter(context.score.occupancy.buildings, building =>
				hex.vertices.includes(building.vertex),
			)

			const blocked = Array.reduce(here, 0, (sum, building) => {
				if (building.seat === context.score.seat) return sum - Weights.robberOwnPenalty

				const points = Option.match(publicSeat(building.seat)(context), {
					onNone: () => 0,
					onSome: seat => seat.points,
				})

				const weight = building.kind === "city" ? Weights.robberCity : Weights.robberSettlement

				return sum + weight * pips(hex.face) * (1 + Weights.robberLeader * points)
			})

			const opponents = HashSet.fromIterable(
				Array.map(
					Array.filter(here, building => building.seat !== context.score.seat),
					building => building.seat,
				),
			)

			const stealable = Array.some(
				context.view.seats,
				seat => HashSet.has(opponents, seat.id) && seat.handCount > 0,
			)

			return blocked + (stealable ? Weights.robberSteal : 0)
		},
	})

/** Victim with the most cards; ties go to the most public points, then seat order. */
const victimValue = (context: Context, victim: SeatId) =>
	Option.match(publicSeat(victim)(context), {
		onNone: () => 0,
		onSome: seat => 100 * seat.handCount + seat.points,
	})

/**
 * The attempt for the decision the seat owes during normal play, or none. The
 * bot answers offers and, on its own turn, proposes to the seats its view lets
 * it ask. It has no memory, so it would ask the same seat again: whoever hands
 * it the view takes out the seats already asked.
 */
export const decideTurn = (bot: PlayingBotView): Option.Option<TurnAttempt> => {
	const context = contextOf(bot)
	const turn = context.view.turn

	switch (turn.kind) {
		case "none":
		case "unavailable":
		// It offers nothing on another seat's turn, and waits for the answer to its own offer.
		case "proposing":
		case "offering":
			return Option.none()
		case "responding":
			return Option.some(answerOffer(context, turn))
		case "awaiting-roll": {
			// A Knight before the roll only when the robber blocks the bot's own production.
			const knight = Array.findFirst(turn.plays, play => play.kind === "play-knight")

			return robberOnOwnHex(context) && Option.isSome(knight) ? knight : Option.some(turn.roll)
		}

		case "actions":
			return Option.some(decideActions(context, turn))
		case "free-roads":
			return best(turn.roads, road => context.score.roadValue(road.edge))
		case "discarding":
			return Option.some({
				kind: "discard",
				expected: turn.expected,
				cards: discardCards(context.hand, turn.required),
			})
		case "moving-robber":
			return best(turn.moves, move => robberValue(context, move.target.hex))
		case "choosing-victim":
			return best(turn.choices, choice => victimValue(context, choice.victim))
	}
}
