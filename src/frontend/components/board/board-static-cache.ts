import type {
	BoardRenderAssets,
	BoardRenderParams,
} from "@/frontend/components/board/board-draw-types"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { BOARD_CANVAS_HEIGHT, BOARD_CANVAS_WIDTH } from "@/frontend/components/board/board-bounds"
import { drawBoardStaticLayers } from "@/frontend/components/board/board-layers"
import { buildingPlacementKey } from "@/frontend/components/board/placement-keys"

/** Board static cache. */
export type BoardStaticCache = {
	canvas: HTMLCanvasElement
	dpr: number
	contentKey: string
	excludeAnimKeys: string
}

function fingerprintBoard(board: ReadonlyBoardSnapshot): string {
	const hexes = board.hexes.map(h => `${h.terrain}:${h.number ?? "n"}`).join(";")
	const ports = board.ports
		.map(p => `${p.type}:${p.resource ?? ""}:${p.intersectionIds[0]}-${p.intersectionIds[1]}`)
		.join(";")
	return `${hexes}|${ports}|${board.robberHexId}`
}

function fingerprintGameState(gameState: GamePublicState | null): string {
	if (!gameState) return "none"
	const roads = gameState.roads
		.map(r => `${r.edgeId}:${r.playerId}`)
		.sort()
		.join(",")
	const buildings = gameState.buildings
		.map(b => `${buildingPlacementKey(b.kind, b.intersectionId)}:${b.playerId}`)
		.sort()
		.join(",")
	const colors = gameState.players
		.map(p => `${p.userId}:${p.color}`)
		.sort()
		.join(",")
	return `${roads}|${buildings}|${colors}`
}

/** Board static content key. */
export function boardStaticContentKey(params: {
	board: ReadonlyBoardSnapshot | null
	gameState: GamePublicState | null
	highlightIntersections: number[]
	highlightEdges: number[]
	assetsReady: number
}): string {
	if (!params.board) return `${params.assetsReady}|empty`
	const hi = params.highlightIntersections.join(",")
	const he = params.highlightEdges.join(",")
	return `${params.assetsReady}|${fingerprintBoard(params.board)}|${fingerprintGameState(params.gameState)}|${hi}|${he}`
}

/** Animating keys signature. */
export function animatingKeysSignature(keys: ReadonlySet<string>): string {
	return [...keys].sort().join("|")
}

/** Rebuild board static cache. */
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
	drawBoardStaticLayers(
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
