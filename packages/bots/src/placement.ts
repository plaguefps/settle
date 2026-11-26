import type { PlacingBotView } from "./view"
import type { SetupAttempt } from "@settle/game-engine"
import { Array, Option } from "effect"
import { best, scoring } from "./board"

/**
 * Initial placement, both rounds. A settlement goes on the projected vertex
 * with the best `vertexValue` (production pips, resource diversity, resources
 * the seat does not yet produce, ports). Its road goes on the projected edge
 * pointing toward the best open spot, by `roadValue`.
 */
export const decidePlacement = (bot: PlacingBotView): Option.Option<SetupAttempt> => {
	const { progress } = bot.view
	const seat = bot.viewer

	const score = scoring({
		board: bot.board,
		seat,
		occupancy: {
			// Initial placement holds settlements only; cities come later.
			buildings: Array.map(bot.view.settlements, settlement => ({
				...settlement,
				kind: "settlement" as const,
			})),
			roads: bot.view.roads,
		},
	})

	if (progress.kind === "settlement")
		return Option.map(best(progress.legalVertices, score.vertexValue), (vertex): SetupAttempt => ({
			expected: progress.expected,
			seat,
			placement: { kind: "settlement", vertex },
		}))

	if (progress.kind === "road")
		return Option.map(best(progress.legalEdges, score.roadValue), (edge): SetupAttempt => ({
			expected: progress.expected,
			seat,
			placement: { kind: "road", edge },
		}))

	// Waiting on another seat, or setup is complete: nothing is owed.
	return Option.none()
}
