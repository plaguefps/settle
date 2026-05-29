import type { BoardRenderAssets, BoardRenderParams } from "@/components/board/board-draw-types"
import { BOARD_CANVAS_HEIGHT, BOARD_CANVAS_WIDTH } from "@/components/board/board-bounds"
import { drawBoardStatic } from "@/components/board/board-draw"
import { drawPlacementPopOverlay } from "@/components/board/board-layers"

export type BoardStaticCache = {
	canvas: HTMLCanvasElement
	dpr: number
	contentKey: string
	excludeAnimKeys: string
}

export function boardStaticContentKey(params: {
	board: BoardRenderParams["board"]
	gameState: BoardRenderParams["gameState"]
	highlightIntersections: number[]
	highlightEdges: number[]
	assetsReady: number
}): string {
	const hi = params.highlightIntersections.join(",")
	const he = params.highlightEdges.join(",")
	const gs = params.gameState
		? `${params.gameState.roads.length}:${params.gameState.buildings.length}:${params.gameState.players.map(p => p.color).join(",")}`
		: "none"
	return `${params.assetsReady}|${params.board?.robberHexId ?? "x"}|${hi}|${he}|${gs}`
}

export function animatingKeysSignature(keys: ReadonlySet<string>): string {
	return [...keys].sort().join("|")
}

export function rebuildBoardStaticCache(
	cache: BoardStaticCache | null,
	dpr: number,
	contentKey: string,
	excludeAnimKeys: string,
	params: BoardRenderParams,
	assets: BoardRenderAssets,
	animatingKeys: ReadonlySet<string>,
): BoardStaticCache {
	const needsRebuild =
		!cache ||
		cache.dpr !== dpr ||
		cache.contentKey !== contentKey ||
		cache.excludeAnimKeys !== excludeAnimKeys

	if (!needsRebuild) return cache

	const canvas = cache?.canvas ?? document.createElement("canvas")
	canvas.width = Math.round(BOARD_CANVAS_WIDTH * dpr)
	canvas.height = Math.round(BOARD_CANVAS_HEIGHT * dpr)
	const ctx = canvas.getContext("2d")
	if (!ctx) {
		return cache ?? { canvas, dpr, contentKey, excludeAnimKeys }
	}

	ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
	drawBoardStatic(
		ctx,
		BOARD_CANVAS_WIDTH,
		BOARD_CANVAS_HEIGHT,
		params,
		assets,
		undefined,
		animatingKeys.size > 0 ? animatingKeys : undefined,
	)

	return { canvas, dpr, contentKey, excludeAnimKeys }
}

export function drawAnimatingPlacementOverlay(
	ctx: CanvasRenderingContext2D,
	params: BoardRenderParams,
	assets: BoardRenderAssets,
	placementScales: Map<string, number>,
	animatingKeys: ReadonlySet<string>,
) {
	drawPlacementPopOverlay(ctx, params, assets, placementScales, animatingKeys)
}
