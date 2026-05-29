import type { BoardPieceImages } from "@/components/board/board-draw-types"
import type { GamePublicState } from "@/game/protocol/messages"
import {
	boardPx,
	BUILDING_SHADOW_RX,
	BUILDING_SHADOW_RY,
	CITY_ICON_SIZE,
	SETTLEMENT_ICON_SIZE,
} from "@/components/board/board-layout"

export type PlacementScale = Map<string, number>

function placementKey(kind: string, id: number): string {
	return `${kind}:${id}`
}

export function drawBuildingsLayer(
	ctx: CanvasRenderingContext2D,
	gameState: GamePublicState,
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	pieceImages: Map<string, BoardPieceImages>,
	placementScales: PlacementScale | undefined,
	skipPlacementKeys?: ReadonlySet<string>,
) {
	for (const building of gameState.buildings) {
		const key = placementKey(building.kind, building.intersectionId)
		if (skipPlacementKeys?.has(key)) continue
		const pos = positions[building.intersectionId]
		if (!pos) continue
		const color = gameState.players.find(p => p.userId === building.playerId)?.color ?? "#fff"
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

export { placementKey as buildingPlacementKey }
