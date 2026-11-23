import type { PlayingBotView } from "./view"
import {
	BuildingCosts,
	DevelopmentCost,
	type BuildAttempt,
	type CardVector,
	type PlayerTurn,
	type PlayerView,
	type SeatId,
	type TurnAttempt,
} from "@settle/game-engine"
import { Resource, type HexId, type VertexId } from "@settle/game-model"
import { Array, HashSet, Match, Option, Record } from "effect"
import { best, pips, scoring } from "./board"
import { Weights, reserve } from "./weights"

type Hand = Readonly<Record<Resource, number>>

type Actions = Extract<PlayerTurn, { kind: "actions" }>

type BuildKind = BuildAttempt["target"]["kind"]

/** What the bot saves for. A development card is the fallback. */
type Goal = BuildKind | "development"

const goalCost: Readonly<Record<Goal, Hand>> = {
	settlement: BuildingCosts.settlement,
	city: BuildingCosts.city,
	road: BuildingCosts.road,
	development: DevelopmentCost,
}

/** Copies of each resource in the game; the bank holds whatever no hand holds. */
const copies = 19

const total = (hand: Hand) => Array.reduce(Resource.literals, 0, (sum, r) => sum + hand[r])

/** Cards still missing to pay `cost` from `hand`. */
const deficit = (hand: Hand, cost: Hand) =>
	Array.reduce(Resource.literals, 0, (sum, r) => sum + Math.max(0, cost[r] - hand[r]))

const covers = (hand: Hand, cost: Hand) => deficit(hand, cost) === 0

const minus = (hand: Hand, cost: Hand): Hand => Record.map(hand, (count, r) => count - cost[r])

const plus = (hand: Hand, cards: Hand): Hand => Record.map(hand, (count, r) => count + cards[r])

/** Everything a turn decision reads, computed once from the bot's own view. */
type Context = {
	readonly view: PlayerView
	readonly score: ReturnType<typeof scoring>
	readonly hand: Hand
	readonly supply: PlayerView["seats"][number]["supply"]
}

const contextOf = (bot: PlayingBotView): Context => ({
	view: bot.view,
	score: scoring({
		board: bot.board,
		seat: bot.viewer,
		occupancy: { buildings: bot.view.buildings, roads: bot.view.roads },
	}),
	hand: bot.view.own.hand,
	// A playing view always lists its viewer; an empty supply only makes the bot more cautious.
	supply: Option.match(
		Array.findFirst(bot.view.seats, seat => seat.id === bot.viewer),
		{ onNone: () => ({ settlements: 0, roads: 0, cities: 0 }), onSome: seat => seat.supply },
	),
})

const ownBuildings = ({ score }: Context) =>
	Array.filter(score.occupancy.buildings, building => building.seat === score.seat)

const publicSeat = (context: Context, seat: SeatId) =>
	Array.findFirst(context.view.seats, entry => entry.id === seat)

/** True when the robber sits on a hex where the bot has a building. */
const robberOnOwnHex = (context: Context) =>
	Option.match(context.score.hex(context.view.robber), {
		onNone: () => false,
		onSome: hex =>
			Array.some(ownBuildings(context), building => hex.vertices.includes(building.vertex)),
	})

/**
 * The goal the bot saves for. Among settlement (when its roads reach an open
 * spot), city (when it has a settlement to upgrade), and road (when no spot
 * is reachable yet but a road would lead to one), it picks the fewest missing
 * cards; ties prefer that order. A goal the hand already covers but the
 * engine offers no build for is blocked and skipped. With none left it saves
 * for a development card while the deck lasts.
 */
const chooseGoal = (context: Context, turn: Actions): Option.Option<Goal> => {
	const { hand, supply, score } = context

	const offered = (kind: BuildKind) => Array.some(turn.builds, build => build.target.kind === kind)

	const possible = (goal: BuildKind) =>
		Match.value(goal).pipe(
			Match.when("settlement", () => supply.settlements > 0 && score.reachableSpots.length > 0),
			Match.when(
				"city",
				() =>
					supply.cities > 0 &&
					Array.some(ownBuildings(context), building => building.kind === "settlement"),
			),
			Match.when(
				"road",
				() =>
					supply.roads > 0 &&
					supply.settlements > 0 &&
					score.reachableSpots.length === 0 &&
					Array.some(score.frontierEdges, edge => score.roadValue(edge) > 0),
			),
			Match.exhaustive,
		)

	const candidates = Array.filter(
		["settlement", "city", "road"] as const,
		goal => possible(goal) && (!covers(hand, goalCost[goal]) || offered(goal)),
	)

	const nearest = best(candidates, goal => -deficit(hand, goalCost[goal]))

	if (Option.isSome(nearest)) return nearest

	const development =
		context.view.deck > 0 && (!covers(hand, DevelopmentCost) || Option.isSome(turn.buy))

	return development ? Option.some("development") : Option.none()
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
	const spare = covers(minus(context.hand, BuildingCosts.road), BuildingCosts.road)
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
		Option.match(goal, { onNone: () => 0, onSome: g => deficit(cards, goalCost[g]) })

	const plenty = best(
		Array.getSomes(
			Array.map(turn.plays, play =>
				play.kind === "play-year-of-plenty" ? Option.some(play) : Option.none(),
			),
		),
		play => missing(hand) - missing(plus(hand, play.cards)),
	)

	if (Option.isSome(plenty) && missing(plus(hand, plenty.value.cards)) < missing(hand))
		return plenty

	/** Cards of `resource` the opponents hold together. */
	const held = (resource: Resource) => copies - context.view.bank[resource] - hand[resource]

	const needed = (resource: Resource) =>
		Option.match(goal, { onNone: () => false, onSome: g => hand[resource] < goalCost[g][resource] })

	const monopoly = best(
		Array.getSomes(
			Array.map(turn.plays, play =>
				play.kind === "play-monopoly" ? Option.some(play) : Option.none(),
			),
		),
		play => held(play.resource) * (needed(play.resource) ? Weights.monopolyNeed : 1),
	)

	if (Option.isSome(monopoly) && held(monopoly.value.resource) >= Weights.monopolyMinimum)
		return monopoly

	const roadBuilding = Array.findFirst(turn.plays, play => play.kind === "play-road-building")

	if (Option.isSome(roadBuilding) && context.supply.roads >= 2) return roadBuilding

	return knight
}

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
	const shortfall = deficit(hand, cost)

	if (shortfall === 0) return Option.none()
	const spare = (resource: Resource) => hand[resource] - reserve[resource]

	const trades = Array.reduce(
		Resource.literals,
		0,
		(sum, r) => sum + Math.max(0, Math.floor(spare(r) / turn.rates[r])),
	)

	if (trades < shortfall && total(hand) <= Weights.crowdedHand) return Option.none()

	const usable = Array.filter(
		turn.maritime,
		trade =>
			hand[trade.receive] < cost[trade.receive] && spare(trade.give) >= turn.rates[trade.give],
	)

	return best(
		usable,
		// The largest shortfall first, then the give with the most left over after paying.
		trade =>
			100 * (cost[trade.receive] - hand[trade.receive]) +
			spare(trade.give) -
			turn.rates[trade.give],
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
			deficit(minus(context.hand, DevelopmentCost), goalCost[g]) <=
				deficit(context.hand, goalCost[g]),
	})

	return Option.firstSomeOf<TurnAttempt>([
		choosePlay(context, turn, goal),
		chooseBuild(context, turn, goal),
		buyKeepsGoal ? turn.buy : Option.none(),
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

				const points = Option.match(publicSeat(context, building.seat), {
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
	Option.match(publicSeat(context, victim), {
		onNone: () => 0,
		onSome: seat => 100 * seat.handCount + seat.points,
	})

const widen = <A extends TurnAttempt>(attempt: Option.Option<A>): Option.Option<TurnAttempt> =>
	attempt

/**
 * The attempt for the decision the seat owes during normal play, or none.
 * Trades are declined and never proposed: this milestone's bot does not
 * trade with players.
 */
export const decideTurn = (bot: PlayingBotView): Option.Option<TurnAttempt> => {
	const context = contextOf(bot)

	return Match.value(context.view.turn).pipe(
		Match.discriminatorsExhaustive("kind")({
			none: () => Option.none<TurnAttempt>(),
			unavailable: () => Option.none<TurnAttempt>(),
			// The bot never proposes, so it is never left waiting on its own offer.
			proposing: () => Option.none<TurnAttempt>(),
			offering: () => Option.none<TurnAttempt>(),
			responding: turn => widen(Option.some(turn.close)),
			"awaiting-roll": turn => {
				// A Knight before the roll only when the robber blocks the bot's own production.
				const knight = Array.findFirst(turn.plays, play => play.kind === "play-knight")

				return robberOnOwnHex(context) && Option.isSome(knight)
					? widen(knight)
					: widen(Option.some(turn.roll))
			},
			actions: turn => Option.some(decideActions(context, turn)),
			"free-roads": turn => widen(best(turn.roads, road => context.score.roadValue(road.edge))),
			discarding: turn =>
				widen(
					Option.some({
						kind: "discard" as const,
						expected: turn.expected,
						cards: discardCards(context.hand, turn.required),
					}),
				),
			"moving-robber": turn =>
				widen(best(turn.moves, move => robberValue(context, move.target.hex))),
			"choosing-victim": turn =>
				widen(best(turn.choices, choice => victimValue(context, choice.victim))),
		}),
	)
}
