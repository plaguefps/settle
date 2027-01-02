import type { PlayingBotView } from "./view"
import type { CardVector, FreeRoadAttempt, PlayerTurn, TurnAttempt } from "@settle/game-engine"
import { type EdgeId, Resource } from "@settle/game-model"
import { Array, Option, pipe } from "effect"
import { afterPlay, chooseMaritime, surelyPaid } from "./bank"
import { best, nearBest, pips } from "./board"
import {
	type Actions,
	buying,
	type Context,
	contextOf,
	costOf,
	exposure,
	goalOf,
	type Plan,
	rate,
	worth,
} from "./goal"
import { covers, type Hand, minus, total } from "./hand"
import { payable, roundsTo } from "./income"
import { robberValue, stealValue } from "./robber"
import { agrees, chooseConfirmation, chooseOffer } from "./trade"
import { Weights } from "./weights"
import { knightWins, winningRoads, winNow } from "./win"

type Responding = Extract<PlayerTurn, { readonly kind: "responding" }>

type Offering = Extract<PlayerTurn, { readonly kind: "offering" }>

/** True when the robber blocks a producing hex where the bot has a building. */
const robberOnOwnHex = ({ board, view }: Context) =>
	Option.exists(
		board.hex(view.robber),
		hex =>
			pips(hex.face) > 0 &&
			Array.some(board.ownBuildings, building => hex.vertices.includes(building.vertex)),
	)

/**
 * What to buy now. Every plan whose first purchase the hand pays for is worth
 * the share of its value that the purchase brings and the cards it saves from a
 * seven, less the points the goal loses while those cards come in again. The
 * goal's own purchase costs it nothing.
 */
const choosePurchase = (
	context: Context,
	turn: Actions,
	goal: Plan,
): ReadonlyArray<TurnAttempt> => {
	const { hand, income, plans } = context
	const rounds = roundsTo(income)(goal.cost)
	const pace = rate(context)(hand)(goal)

	const options = Array.map(
		Array.filter(plans, ({ first: [purchase] }) => covers(costOf(purchase))(hand)),
		plan => {
			const cost = costOf(plan.first[0])
			const rest = minus(cost)(hand)

			return {
				attempts: Array.getSomes(Array.map(plan.first, buying(turn))),
				net:
					(plan.value * total(cost)) / total(plan.cost) +
					exposure(context)(hand) -
					exposure(context)(rest) -
					(plan === goal ? 0 : Weights.delay * pace * (rounds(rest) - rounds(hand))),
			}
		},
	)

	return Option.match(
		best(
			Array.filter(options, ({ attempts, net }) => attempts.length > 0 && net > 0),
			({ net }) => net,
		),
		{ onNone: () => [], onSome: ({ attempts }) => attempts },
	)
}

/**
 * The development card to play during actions, in this order: a Knight when the
 * robber blocks the bot's own hex; Year of Plenty or Monopoly when it pays for
 * the goal at once, or Monopoly when it brings `Weights.monopolyMinimum` cards,
 * whichever leaves the best hand; Road Building when the bot has a road to
 * build; otherwise any Knight.
 */
const choosePlay = (context: Context, turn: Actions): Option.Option<TurnAttempt> => {
	const { hand, income, plans } = context
	const knight = Array.findFirst(turn.plays, play => play.kind === "play-knight")

	if (Option.isSome(knight) && robberOnOwnHex(context)) return knight

	const paid = (cards: Hand) =>
		Option.exists(goalOf(context)(cards), ({ cost }) => payable(income)(cost)(cards))

	const cards = best(
		Array.filter(turn.plays, play => {
			if (play.kind !== "play-year-of-plenty" && play.kind !== "play-monopoly") return false
			const after = afterPlay(context)(play)

			return total(after) - total(hand) >= Weights.monopolyMinimum || (!paid(hand) && paid(after))
		}),
		play => worth(context)(afterPlay(context)(play)),
	)

	return pipe(
		cards,
		Option.orElse(() =>
			Array.some(plans, ({ first: [purchase] }) => purchase.kind === "road")
				? Array.findFirst(turn.plays, play => play.kind === "play-road-building")
				: Option.none(),
		),
		Option.orElse(() => knight),
	)
}

/** The bot's answer to an open offer: it accepts when pending and `agrees`, declines otherwise, and says nothing once answered. */
const answerOffer = (context: Context, turn: Responding): Option.Option<TurnAttempt> => {
	if (turn.current.kind !== "pending") return Option.none()
	const { phase } = context.view

	return Option.some(
		turn.accept.pipe(
			Option.filter(
				() =>
					phase.kind === "actions" &&
					Option.exists(phase.offer, ({ from, terms }) =>
						agrees({ context, partner: from, give: terms.receive, receive: terms.give }),
					),
			),
			Option.getOrElse((): TurnAttempt => turn.decline),
		),
	)
}

/** The bot's follow-up to its own open offer: confirm the best agreeable response, close once everyone has answered, or wait. */
const handleOffer = (context: Context, turn: Offering): Option.Option<TurnAttempt> => {
	const confirmed = chooseConfirmation({ context, confirmations: turn.confirmations })

	if (Option.isSome(confirmed)) return confirmed
	const { phase } = context.view

	const allAnswered =
		phase.kind === "actions" &&
		Option.exists(phase.offer, offer =>
			Array.every(offer.responses, ({ response }) => response.kind !== "pending"),
		)

	return allAnswered ? Option.some(turn.close) : Option.none()
}

/** `choices`, or what `next` gives when there is none. */
const orElse =
	(next: () => ReadonlyArray<TurnAttempt>) =>
	(choices: ReadonlyArray<TurnAttempt>): ReadonlyArray<TurnAttempt> =>
		choices.length > 0 ? choices : next()

/** One decision during the roller's actions. Ends the turn when nothing else applies. */
const decideActions = (context: Context, offered: Actions): ReadonlyArray<TurnAttempt> => {
	const turn = { ...offered, plays: Array.filter(offered.plays, surelyPaid(context)) }
	const goal = goalOf(context)(context.hand)

	const towardGoal = (choose: (plan: Plan) => ReadonlyArray<TurnAttempt>) => () =>
		Option.match(goal, { onNone: () => [], onSome: choose })

	return pipe(
		Option.toArray(winNow({ context, turn })),
		orElse(() => Option.toArray(choosePlay(context, turn))),
		orElse(towardGoal(plan => choosePurchase(context, turn, plan))),
		orElse(
			towardGoal(plan =>
				Option.match(turn.proposal, {
					onNone: () => [],
					onSome: proposal => chooseOffer({ context, goal: plan, proposal }),
				}),
			),
		),
		orElse(towardGoal(plan => Option.toArray(chooseMaritime({ context, goal: plan, turn })))),
		orElse(() => [turn.endTurn]),
	)
}

/**
 * Where a free road goes: toward a win this turn if there is one; or else the
 * first road of the best plan that starts with one; or else one that makes the
 * bot's longest road longer; or else anywhere.
 */
const chooseFreeRoad = (
	context: Context,
	roads: ReadonlyArray<FreeRoadAttempt>,
): ReadonlyArray<FreeRoadAttempt> => {
	const planned = best(
		Array.filter(context.plans, ({ first: [purchase] }) => purchase.kind === "road"),
		rate(context)(context.hand),
	)

	const edges = pipe(
		planned,
		Option.match({
			onNone: () => context.board.extension(context.board.longest + 1, 1),
			onSome: ({ first }) =>
				Option.some(
					Array.flatMap(first, purchase => (purchase.kind === "road" ? [purchase.edge] : [])),
				),
		}),
		Option.getOrElse((): ReadonlyArray<EdgeId> => []),
	)

	// The first of these that names an edge offered; every road is offered last.
	return pipe(
		[winningRoads(context), edges],
		Array.map(wanted => Array.filter(roads, ({ edge }) => wanted.includes(edge))),
		Array.findFirst(wanted => wanted.length > 0),
		Option.getOrElse(() => roads),
	)
}

/**
 * Discards exactly `required` cards, one at a time: always the one whose loss
 * leaves the best hand. So the cards its goal needs go last.
 */
const discardCards = (context: Context, required: number): CardVector => {
	const value = worth(context)
	const without = (hand: Hand, resource: Resource) => ({ ...hand, [resource]: hand[resource] - 1 })
	let kept = context.hand

	for (let count = 0; count < required; count++) {
		const least = best(
			Array.filter(Resource.literals, resource => kept[resource] > 0),
			resource => value(without(kept, resource)),
		)

		// The engine never asks for more than half the hand; stop rather than overdraw.
		if (Option.isNone(least)) break
		kept = without(kept, least.value)
	}

	return minus(kept)(context.hand)
}

/**
 * The attempts for the decision the seat owes during normal play that are about
 * equally good; none when it owes nothing. The bot answers open offers, confirms
 * or closes its own offers, and on its own turn proposes an open-table trade
 * when its view leaves `proposal`. It has no memory, so whoever hands it the
 * view removes `proposal` once it has offered this turn.
 */
export const decideTurn = (bot: PlayingBotView): ReadonlyArray<TurnAttempt> => {
	const context = contextOf(bot)
	const turn = context.view.turn

	switch (turn.kind) {
		case "none":
		case "unavailable":
			return []
		case "offering":
			return Option.toArray(handleOffer(context, turn))
		case "responding":
			return Option.toArray(answerOffer(context, turn))
		case "awaiting-roll": {
			// A Knight before the roll only when it wins, or the robber blocks the bot's own production.
			const knight = Array.filter(turn.plays, play => play.kind === "play-knight")

			return knight.length > 0 && (knightWins(context) || robberOnOwnHex(context))
				? knight
				: [turn.roll]
		}

		case "actions":
			return decideActions(context, turn)
		case "free-roads":
			return chooseFreeRoad(context, turn.roads)
		case "discarding":
			return [
				{
					kind: "discard",
					expected: turn.expected,
					cards: discardCards(context, turn.required),
				},
			]
		case "moving-robber":
			return nearBest(turn.moves, {
				within: Weights.nearEqual,
				score: ({ target }) => robberValue(context)(target.hex),
			})
		case "choosing-victim":
			return nearBest(turn.choices, {
				within: Weights.nearEqual,
				score: ({ victim }) => stealValue(context)(victim),
			})
	}
}
