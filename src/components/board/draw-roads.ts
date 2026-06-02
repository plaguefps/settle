import type { GamePublicState } from "@/game/state/game-schemas"
import { drawRoadSegment } from "@/components/board/draw-road"
import {
	matchesPlacementFilter,
	type PlacementKeyFilter,
} from "@/components/board/placement-filter"
import { roadPlacementKey } from "@/components/board/placement-keys"
import { playerColor } from "@/components/board/player-colors"

/** Draws roads layer on the board canvas. */
export function drawRoadsLayer(
	ctx: CanvasRenderingContext2D,
	gameState: GamePublicState,
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	roadImages: Map<string, HTMLImageElement>,
	playerColors: Map<string, string>,
	placementScales: Map<string, number> | undefined,
	filter?: PlacementKeyFilter,
) {
	for (const road of gameState.roads) {
		const key = roadPlacementKey(road.edgeId)
		if (!matchesPlacementFilter(key, filter)) continue
		const color = playerColor(playerColors, road.playerId)
		const roadImg = roadImages.get(color)
		if (!roadImg) continue
		const scale = placementScales?.get(key) ?? 1
		drawRoadSegment(ctx, road.edgeId, offsetX, offsetY, positions, roadImg, false, scale)
	}
}
