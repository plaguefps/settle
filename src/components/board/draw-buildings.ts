import type { BoardPieceImages } from "@/components/board/board-draw-types"
import type { GamePublicState } from "@/game/protocol/messages"
import {
	boardPx,
	BUILDING_SHADOW_RX,
	BUILDING_SHADOW_RY,
	CITY_ICON_SIZE,
	SETTLEMENT_ICON_SIZE,
} from "@/components/board/board-layout"
import { buildingPlacementKey } from "@/components/board/placement-keys"
import { playerColor } from "@/components/board/player-colors"

export type PlacementScale = Map<string, number>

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

export function drawBuildingsLayer(
	ctx: CanvasRenderingContext2D,
	gameState: GamePublicState,
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	pieceImages: Map<string, BoardPieceImages>,
	playerColors: Map<string, string>,
	placementScales: PlacementScale | undefined,
	filter?: PlacementKeyFilter,
) {
	for (const building of gameState.buildings) {
		const key = buildingPlacementKey(building.kind, building.intersectionId)
		if (!matchesPlacementFilter(key, filter)) continue
		const pos = positions[building.intersectionId]
		if (!pos) continue
		const color = playerColor(playerColors, building.playerId)
		const pieces = pieceImages.get(color)
		if (!pieces) continue

		const px = pos.x + offsetX
		const py = pos.y + offsetY
		const isCity = building.kind === "city"
		const baseSize = isCity ? CITY_ICON_SIZE : SETTLEMENT_ICON_SIZE
		const scale = placementScales?.get(key) ?? 1
		const size = baseSize * scale

		const shadowRx = boardPx(BUILDING_SHADOW_RX) * scale
		const shadowRy = boardPx(BUILDING_SHADOW_RY) * scale
		ctx.fillStyle = "rgba(0,0,0,0.28)"
		ctx.beginPath()
		ctx.ellipse(px, py + boardPx(4) * scale, shadowRx, shadowRy, 0, 0, Math.PI * 2)
		ctx.fill()

		const img = isCity ? pieces.city : pieces.settlement
		const half = size / 2
		ctx.drawImage(img, px - half, py - half, size, size)
	}
}
