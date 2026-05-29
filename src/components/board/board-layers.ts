import type { BoardRenderAssets, BoardRenderParams } from "@/components/board/board-draw-types"
import {
	boardPx,
	HIGHLIGHT_INTERSECTION_RADIUS,
	HIGHLIGHT_INTERSECTION_STROKE,
	ROBBER_ICON_PX,
	ROBBER_ICON_Y_OFFSET,
} from "@/components/board/board-layout"
import { drawBuildingsLayer } from "@/components/board/draw-buildings"
import { drawNumberTokenLayer } from "@/components/board/draw-number-token"
import { clearBoardCanvas } from "@/components/board/draw-ocean"
import { drawPortLayer } from "@/components/board/draw-port"
import { drawRoadSegment } from "@/components/board/draw-road"
import { drawHexBordersLayer, drawTerrainLayer } from "@/components/board/draw-terrain"
import { hexCenter, HEX_COUNT, intersectionPositions } from "@/game/topology/hexes"

export type PlacementScaleMap = Map<string, number>

export function drawBoardStaticLayers(
	ctx: CanvasRenderingContext2D,
	width: number,
	height: number,
	params: BoardRenderParams,
	assets: BoardRenderAssets,
	placementScales?: PlacementScaleMap,
	skipPlacementKeys?: ReadonlySet<string>,
) {
	const { hexSize, offsetX, offsetY, board, gameState, highlightIntersections, highlightEdges } =
		params
	const positions = intersectionPositions(hexSize)

	ctx.clearRect(0, 0, width, height)

	clearBoardCanvas(ctx, width, height)
	drawTerrainLayer(ctx, board, hexSize, offsetX, offsetY, assets.terrainImages)
	drawHexBordersLayer(ctx, hexSize, offsetX, offsetY)

	for (let h = 0; h < HEX_COUNT; h++) {
		const center = hexCenter(h, hexSize)
		const cx = center.x + offsetX
		const cy = center.y + offsetY
		const num = board.hexes[h]?.number
		if (num !== null && num !== undefined) {
			drawNumberTokenLayer(ctx, cx, cy, num, assets.numberTokenImage)
		}
	}

	drawPortLayer(ctx, board.ports, positions, offsetX, offsetY, hexSize, assets.resourceImages)

	if (gameState) {
		for (const road of gameState.roads) {
			const roadKey = `road:${road.edgeId}`
			if (skipPlacementKeys?.has(roadKey)) continue
			const color = gameState.players.find(p => p.userId === road.playerId)?.color ?? "#fff"
			const roadImg = assets.roadImages.get(color)
			if (!roadImg) continue
			const scale = placementScales?.get(roadKey) ?? 1
			drawRoadSegment(ctx, road.edgeId, offsetX, offsetY, positions, roadImg, false, scale)
		}

		drawBuildingsLayer(
			ctx,
			gameState,
			positions,
			offsetX,
			offsetY,
			assets.pieceImages,
			placementScales,
			skipPlacementKeys,
		)
	}

	for (let h = 0; h < HEX_COUNT; h++) {
		if (board.robberHexId !== h || !assets.robberImage) continue
		const center = hexCenter(h, hexSize)
		const cx = center.x + offsetX
		const cy = center.y + offsetY
		const half = ROBBER_ICON_PX / 2
		const shadowY = cy + boardPx(ROBBER_ICON_Y_OFFSET) + half * 0.9
		ctx.fillStyle = "rgba(0,0,0,0.35)"
		ctx.beginPath()
		ctx.ellipse(cx, shadowY, half * 0.85, half * 0.25, 0, 0, Math.PI * 2)
		ctx.fill()
		ctx.drawImage(
			assets.robberImage,
			cx - half,
			cy + boardPx(ROBBER_ICON_Y_OFFSET),
			ROBBER_ICON_PX,
			ROBBER_ICON_PX,
		)
	}

	for (const id of highlightIntersections) {
		const pos = positions[id]
		if (!pos) continue
		ctx.strokeStyle = "#fde047"
		ctx.lineWidth = HIGHLIGHT_INTERSECTION_STROKE
		ctx.beginPath()
		ctx.arc(pos.x + offsetX, pos.y + offsetY, HIGHLIGHT_INTERSECTION_RADIUS, 0, Math.PI * 2)
		ctx.stroke()
	}

	for (const id of highlightEdges) {
		drawRoadSegment(ctx, id, offsetX, offsetY, positions, assets.highlightRoadImage, true)
	}
}

/** Roads and buildings that are mid placement-pop (excluded from the static cache). */
export function drawPlacementPopOverlay(
	ctx: CanvasRenderingContext2D,
	params: BoardRenderParams,
	assets: BoardRenderAssets,
	placementScales: PlacementScaleMap,
	animatingKeys: ReadonlySet<string>,
) {
	if (!params.gameState || animatingKeys.size === 0) return
	const { hexSize, offsetX, offsetY, gameState } = params
	const positions = intersectionPositions(hexSize)

	const onlyAnimating = animatingKeys

	for (const road of gameState.roads) {
		const roadKey = `road:${road.edgeId}`
		if (!onlyAnimating.has(roadKey)) continue
		const color = gameState.players.find(p => p.userId === road.playerId)?.color ?? "#fff"
		const roadImg = assets.roadImages.get(color)
		if (!roadImg) continue
		const scale = placementScales.get(roadKey) ?? 1
		drawRoadSegment(ctx, road.edgeId, offsetX, offsetY, positions, roadImg, false, scale)
	}

	const skipNonAnimating = new Set<string>()
	for (const building of gameState.buildings) {
		const key = `${building.kind}:${building.intersectionId}`
		if (!onlyAnimating.has(key)) skipNonAnimating.add(key)
	}
	drawBuildingsLayer(
		ctx,
		gameState,
		positions,
		offsetX,
		offsetY,
		assets.pieceImages,
		placementScales,
		skipNonAnimating,
	)
}
