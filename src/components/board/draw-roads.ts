import type { GamePublicState } from "@/game/protocol/messages"
import { drawRoadSegment } from "@/components/board/draw-road"
import { roadPlacementKey } from "@/components/board/placement-keys"
import { playerColor } from "@/components/board/player-colors"

type PlacementKeyFilter = {
	skipPlacementKeys?: ReadonlySet<string>
	onlyPlacementKeys?: ReadonlySet<string>
}

function matchesPlacementFilter(key: string, filter: PlacementKeyFilter | undefined): boolean {
	if (!filter) return true
	if (filter.onlyPlacementKeys) return filter.onlyPlacementKeys.has(key)
	if (filter.skipPlacementKeys?.has(key)) return false
	return true
}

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
