import type { BoardPieceImages } from "@/frontend/components/board/board-draw-types"
import type { PlacementScaleMap } from "@/frontend/components/board/board-draw-types"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { Container, Graphics, Sprite } from "pixi.js"
import {
	boardPx,
	BUILDING_SHADOW_RX,
	BUILDING_SHADOW_RY,
	CITY_ICON_SIZE,
	ROAD_SEGMENT_COVER,
	ROAD_SEGMENT_EXTEND,
	ROAD_SEGMENT_HEIGHT,
	ROBBER_ICON_PX,
	ROBBER_ICON_Y_OFFSET,
	SETTLEMENT_ICON_SIZE,
} from "@/frontend/components/board/board-layout"
import {
	matchesPlacementFilter,
	type PlacementKeyFilter,
} from "@/frontend/components/board/placement-filter"
import { buildingPlacementKey, roadPlacementKey } from "@/frontend/components/board/placement-keys"
import { playerColor } from "@/frontend/components/board/player-colors"
import { EDGE_INTERSECTIONS } from "@/shared/game/topology/hexes"

function addRoadSprite(
	parent: Container,
	edgeId: number,
	offsetX: number,
	offsetY: number,
	positions: { x: number; y: number }[],
	roadTexture: import("pixi.js").Texture,
	scale = 1,
) {
	const ends = EDGE_INTERSECTIONS[edgeId]
	if (!ends) return
	const [a, b] = ends
	const pa = positions[a]
	const pb = positions[b]
	if (!pa || !pb) return

	const x1 = pa.x + offsetX
	const y1 = pa.y + offsetY
	const x2 = pb.x + offsetX
	const y2 = pb.y + offsetY
	const mx = (x1 + x2) / 2
	const my = (y1 + y2) / 2
	const angle = Math.atan2(y2 - y1, x2 - x1)
	const length = Math.hypot(x2 - x1, y2 - y1)
	const extend = boardPx(ROAD_SEGMENT_EXTEND)
	const drawLength = (length * ROAD_SEGMENT_COVER + extend * 2) * scale
	const height = boardPx(ROAD_SEGMENT_HEIGHT) * scale

	const sprite = new Sprite(roadTexture)
	sprite.anchor.set(0.5)
	sprite.position.set(mx, my)
	sprite.rotation = angle
	sprite.width = drawLength
	sprite.height = height
	parent.addChild(sprite)
}

export function addRoadsLayer(
	parent: Container,
	gameState: GamePublicState,
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	roadTextures: Map<string, import("pixi.js").Texture>,
	playerColors: Map<string, string>,
	placementScales: PlacementScaleMap | undefined,
	filter?: PlacementKeyFilter,
) {
	for (const road of gameState.roads) {
		const key = roadPlacementKey(road.edgeId)
		if (!matchesPlacementFilter(key, filter)) continue
		const color = playerColor(playerColors, road.playerId)
		const tex = roadTextures.get(color)
		if (!tex) continue
		const scale = placementScales?.get(key) ?? 1
		addRoadSprite(parent, road.edgeId, offsetX, offsetY, positions, tex, scale)
	}
}

export function addBuildingsLayer(
	parent: Container,
	gameState: GamePublicState,
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	pieceImages: Map<string, BoardPieceImages>,
	playerColors: Map<string, string>,
	placementScales: PlacementScaleMap | undefined,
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

		const shadow = new Graphics()
		shadow.ellipse(
			px,
			py + boardPx(4) * scale,
			boardPx(BUILDING_SHADOW_RX) * scale,
			boardPx(BUILDING_SHADOW_RY) * scale,
		)
		shadow.fill({ color: 0x000000, alpha: 0.28 })
		parent.addChild(shadow)

		const tex = isCity ? pieces.city : pieces.settlement
		const sprite = new Sprite(tex)
		sprite.anchor.set(0.5)
		sprite.position.set(px, py)
		sprite.width = size
		sprite.height = size
		parent.addChild(sprite)
	}
}

export function addRobber(
	parent: Container,
	robberHexId: number,
	hexSize: number,
	offsetX: number,
	offsetY: number,
	robberTexture: import("pixi.js").Texture,
	hexCenter: (h: number, size: number) => { x: number; y: number },
) {
	const center = hexCenter(robberHexId, hexSize)
	const cx = center.x + offsetX
	const cy = center.y + offsetY
	const half = ROBBER_ICON_PX / 2
	const shadowY = cy + boardPx(ROBBER_ICON_Y_OFFSET) + half * 0.9

	const shadow = new Graphics()
	shadow.ellipse(cx, shadowY, half * 0.85, half * 0.25)
	shadow.fill({ color: 0x000000, alpha: 0.35 })
	parent.addChild(shadow)

	const sprite = new Sprite(robberTexture)
	sprite.position.set(cx - half, cy + boardPx(ROBBER_ICON_Y_OFFSET))
	sprite.width = ROBBER_ICON_PX
	sprite.height = ROBBER_ICON_PX
	parent.addChild(sprite)
}
