import type { BoardRenderAssets } from "@/components/board/board-draw-types"
import type { BoardViewState } from "@/components/board/board-view-state"
import type { PlacementPopController } from "@/components/board/placement-pop-controller"
import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import type { RefObject } from "react"
import { useCallback, useEffect, useMemo, useRef } from "react"
import {
	BOARD_CANVAS_HEIGHT,
	BOARD_CANVAS_WIDTH,
	getBoardDrawOffset,
} from "@/components/board/board-bounds"
import { drawBoardPulses } from "@/components/board/board-draw"
import { drawPlacementPopOverlay } from "@/components/board/board-layers"
import { BOARD_HEX_SIZE } from "@/components/board/board-layout"
import {
	animatingKeysSignature,
	boardStaticContentKey,
	rebuildBoardStaticCache,
	type BoardStaticCache,
} from "@/components/board/board-static-cache"
import { applyBoardViewTransform } from "@/components/board/board-view-state"
import { buildPlayerColorLookup } from "@/components/board/player-colors"
import { intersectionPositions } from "@/game/topology/hexes"

const ROBBER_TARGET_PULSE_MS = 1200
/** Below this scale the placement-pop overlay is effectively invisible. */
const PLACEMENT_POP_CACHE_EXCLUDE_MIN_SCALE = 0.05

function animatingKeysExcludingStaticCache(
	animKeys: ReadonlySet<string>,
	placementScales: Map<string, number>,
): ReadonlySet<string> {
	if (animKeys.size === 0) return animKeys
	const excluded = new Set<string>()
	for (const key of animKeys) {
		const scale = placementScales.get(key) ?? 0
		if (scale >= PLACEMENT_POP_CACHE_EXCLUDE_MIN_SCALE) excluded.add(key)
	}
	return excluded
}

export type UseBoardRendererInput = {
	canvasRef: RefObject<HTMLCanvasElement | null>
	viewRef: RefObject<BoardViewState>
	view: BoardViewState
	viewportSize: { width: number; height: number }
	board: BoardSnapshot | null
	gameState: GamePublicState | null
	buildAssets: () => BoardRenderAssets | null
	assetsReady: number
	placementPop: PlacementPopController
	highlightIntersections: number[]
	highlightEdges: number[]
	selectableHexes?: number[]
	selectableEdges?: number[]
}

export function useBoardRenderer({
	canvasRef,
	viewRef,
	view,
	viewportSize,
	board,
	gameState,
	buildAssets,
	assetsReady,
	placementPop,
	highlightIntersections,
	highlightEdges,
	selectableHexes,
	selectableEdges,
}: UseBoardRendererInput) {
	const staticCacheRef = useRef<BoardStaticCache | null>(null)
	const drawOffset = getBoardDrawOffset()

	const contentKey = useMemo(
		() =>
			boardStaticContentKey({
				board,
				gameState,
				highlightIntersections,
				highlightEdges,
				assetsReady,
			}),
		[board, gameState, highlightIntersections, highlightEdges, assetsReady],
	)

	const drawFrame = useCallback(
		(pulsePhase: number, now: number) => {
			const canvas = canvasRef.current
			if (!canvas || !board || viewportSize.width <= 0) return

			placementPop.tick(now)

			const ctx = canvas.getContext("2d")
			if (!ctx) return
			const assets = buildAssets()
			if (!assets) return

			const dpr = canvas.width / viewportSize.width
			const vpW = viewportSize.width
			const vpH = viewportSize.height
			const currentView = viewRef.current

			const playerColors = buildPlayerColorLookup(gameState)
			const renderParams = {
				hexSize: BOARD_HEX_SIZE,
				offsetX: drawOffset.offsetX,
				offsetY: drawOffset.offsetY,
				board,
				gameState,
				playerColors,
				highlightIntersections,
				highlightEdges,
			}
			const positions = intersectionPositions(BOARD_HEX_SIZE)

			const animKeys = placementPop.getAnimatingKeys()
			const placementScales = placementPop.getPlacementScales()
			const cacheSkipKeys = animatingKeysExcludingStaticCache(animKeys, placementScales)

			const excludeAnimKeys = animatingKeysSignature(cacheSkipKeys)

			staticCacheRef.current = rebuildBoardStaticCache(
				staticCacheRef.current,
				dpr,
				contentKey,
				excludeAnimKeys,
				renderParams,
				assets,
				cacheSkipKeys,
			)

			ctx.setTransform(1, 0, 0, 1, 0, 0)
			ctx.clearRect(0, 0, canvas.width, canvas.height)
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

			const cached = staticCacheRef.current
			if (cached) {
				ctx.save()
				applyBoardViewTransform(ctx, vpW, vpH, currentView)
				ctx.shadowColor = "rgba(0, 0, 0, 0.42)"
				ctx.shadowBlur = 32
				ctx.shadowOffsetY = 16
				ctx.drawImage(cached.canvas, 0, 0, BOARD_CANVAS_WIDTH, BOARD_CANVAS_HEIGHT)
				ctx.restore()

				if (animKeys.size > 0) {
					ctx.save()
					applyBoardViewTransform(ctx, vpW, vpH, currentView)
					drawPlacementPopOverlay(ctx, renderParams, assets, placementScales, animKeys)
					ctx.restore()
				}
			}

			ctx.save()
			applyBoardViewTransform(ctx, vpW, vpH, currentView)
			drawBoardPulses(
				ctx,
				BOARD_HEX_SIZE,
				drawOffset.offsetX,
				drawOffset.offsetY,
				positions,
				selectableHexes,
				selectableEdges,
				pulsePhase,
			)
			ctx.restore()
		},
		[
			board,
			gameState,
			highlightIntersections,
			highlightEdges,
			selectableHexes,
			selectableEdges,
			viewportSize,
			drawOffset.offsetX,
			drawOffset.offsetY,
			buildAssets,
			contentKey,
			canvasRef,
			viewRef,
			placementPop,
		],
	)

	useEffect(() => {
		const needsContinuousFrame = () =>
			(selectableHexes?.length ?? 0) + (selectableEdges?.length ?? 0) > 0 ||
			placementPop.hasActiveAnimations()

		const pulseStart = performance.now()
		let frameId = 0

		const paint = (now: number) => {
			const pulsePhase = needsContinuousFrame()
				? ((now - pulseStart) % ROBBER_TARGET_PULSE_MS) / ROBBER_TARGET_PULSE_MS
				: 0
			drawFrame(pulsePhase, now)
		}

		const loop = (now: number) => {
			paint(now)
			if (needsContinuousFrame()) frameId = requestAnimationFrame(loop)
		}

		paint(performance.now())
		if (needsContinuousFrame()) frameId = requestAnimationFrame(loop)

		return () => cancelAnimationFrame(frameId)
	}, [drawFrame, selectableHexes, selectableEdges, view, contentKey, placementPop])
}
