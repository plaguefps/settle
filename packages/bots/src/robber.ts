import type { SeatId } from "@settle/game-engine"
import { type HexId, Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { pips } from "./board"
import { type Context, goalOf, publicSeat } from "./goal"
import { total } from "./hand"
import { Weights } from "./weights"

/**
 * How much slowing a seat down matters: it doubles as the points the seat may
 * still need halve. Hidden cards count for the points they hold on average.
 */
const threat = (context: Context, seat: SeatId): number =>
	Option.match(publicSeat(seat)(context), {
		onNone: () => 0,
		onSome: ({ points, developmentCount }) =>
			8 /
			Math.max(
				1.5,
				context.view.rules.pointsToWin + 0.5 - points - Weights.hiddenPoint * developmentCount,
			),
	})

/**
 * What stealing from `seat` is worth: more the closer it is to winning, and the
 * more of its income is in cards the bot's goal lacks. Nothing when it holds
 * no card.
 */
export const stealValue =
	(context: Context) =>
	(seat: SeatId): number => {
		const { board, hand } = context
		const { cards } = board.incomeOf(board.occupancy.buildings, seat)

		const wanted = Option.match(goalOf(context)(hand), {
			onNone: () => 0,
			onSome: ({ cost }) =>
				Array.reduce(
					Array.filter(Resource.literals, resource => hand[resource] < cost[resource]),
					0,
					(sum, resource) => sum + cards[resource],
				),
		})

		return Option.exists(publicSeat(seat)(context), ({ handCount }) => handCount > 0)
			? threat(context, seat) + (wanted === 0 ? 0 : (Weights.stealWanted * wanted) / total(cards))
			: 0
	}

/**
 * What the robber on a hex is worth: the pips it blocks, a city's twice, each
 * counted by how close its seat is to winning, and the best steal there. One of
 * the bot's own buildings rules a hex out while any other is left.
 */
export const robberValue =
	(context: Context) =>
	(id: HexId): number => {
		const { board } = context

		return Option.match(board.hex(id), {
			onNone: () => -Infinity,
			onSome: ({ face, vertices }) => {
				const here = Array.filter(board.occupancy.buildings, ({ vertex }) =>
					vertices.includes(vertex),
				)

				const blocked = Array.reduce(here, 0, (sum, { seat, kind }) =>
					seat === board.seat
						? sum - Weights.robberOwnPenalty
						: sum + (kind === "city" ? 2 : 1) * pips(face) * threat(context, seat),
				)

				const steal = Math.max(
					0,
					...Array.map(
						Array.filter(here, ({ seat }) => seat !== board.seat),
						({ seat }) => stealValue(context)(seat),
					),
				)

				return blocked + steal
			},
		})
	}
