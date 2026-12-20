import type { PlacingBotView } from "./view"
import type { SetupAttempt } from "@settle/game-engine"
import type { VertexId } from "@settle/game-model"
import { Array } from "effect"
import { nearBest, reading } from "./board"
import { speed } from "./income"
import { Weights } from "./weights"

/**
 * Initial placement, both rounds: the attempts about equally good, none when
 * the seat owes nothing. A settlement goes where the seat would make points
 * fastest, counted together with the settlement it has. Its road goes toward
 * the spot that would speed that up the most, each further road counting a spot
 * down by `Weights.roadRisk`.
 */
export const decidePlacement = (bot: PlacingBotView): ReadonlyArray<SetupAttempt> => {
	const { progress, settlements, roads, seats } = bot.view
	const seat = bot.viewer

	const board = reading({
		board: bot.board,
		seat,
		seats: seats.length,
		occupancy: {
			// Initial placement holds settlements only; cities come later.
			buildings: Array.map(settlements, settlement => ({ ...settlement, kind: "settlement" })),
			roads,
		},
	})

	const speedWith = (vertex: VertexId) =>
		speed(board.incomeOf([...board.ownBuildings, { vertex, seat, kind: "settlement" }], seat))

	if (progress.kind === "settlement")
		return Array.map(
			nearBest(progress.legalVertices, { within: Weights.nearEqual, score: speedWith }),
			vertex => ({
				expected: progress.expected,
				seat,
				placement: { kind: "settlement", vertex },
			}),
		)

	if (progress.kind === "road")
		return Array.map(
			nearBest(progress.legalEdges, {
				within: Weights.nearEqual,
				score: edge =>
					Array.reduce(board.spotsBeyond(edge), 0, (top, { vertex, path }) =>
						Math.max(top, speedWith(vertex) * Weights.roadRisk ** path.length),
					),
			}),
			edge => ({ expected: progress.expected, seat, placement: { kind: "road", edge } }),
		)

	// Waiting on another seat, or setup is complete: nothing is owed.
	return []
}
