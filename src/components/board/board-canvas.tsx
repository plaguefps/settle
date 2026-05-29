import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import { useCallback, useEffect, useRef } from "react"
import {
	BOARD_CANVAS_HEIGHT,
	BOARD_CANVAS_WIDTH,
	getBoardDrawOffset,
} from "@/components/board/board-bounds"
import { drawBoardPulses } from "@/components/board/board-draw"
import { BOARD_HEX_SIZE } from "@/components/board/board-layout"
import {
	allIntersectionIds,
	pickEdge,
	pickHex,
	pickIntersection,
} from "@/components/board/board-pick"
import {
	animatingKeysSignature,
	boardStaticContentKey,
	drawAnimatingPlacementOverlay,
	rebuildBoardStaticCache,
	type BoardStaticCache,
} from "@/components/board/board-static-cache"
import { applyBoardViewTransform } from "@/components/board/board-view-state"
import { useBoardAssets } from "@/components/board/use-board-assets"
import { useBoardViewport } from "@/components/board/use-board-viewport"
import { usePlacementPop } from "@/components/board/use-placement-pop"
import { intersectionPositions } from "@/game/topology/hexes"

const ROBBER_TARGET_PULSE_MS = 1200

type BoardCanvasProps = {
	board: BoardSnapshot | null
	gameState: GamePublicState | null
	onIntersectionClick?: (id: number) => void
	onEdgeClick?: (id: number) => void
	onHexClick?: (hexId: number) => void
	highlightIntersections?: number[]
	highlightEdges?: number[]
	selectableIntersections?: number[]
	selectableEdges?: number[]
	selectableHexes?: number[]
}

export function BoardCanvas({
	board,
	gameState,
	onIntersectionClick,
	onEdgeClick,
	onHexClick,
	highlightIntersections = [],
	highlightEdges = [],
	selectableIntersections,
	selectableEdges,
	selectableHexes,
}: BoardCanvasProps) {
	const { assetsReady, buildAssets } = useBoardAssets(gameState)
	const { placementScales, animatingKeys } = usePlacementPop(gameState)
	const {
		viewportRef,
		canvasRef,
		viewportSize,
		view,
		viewRef,
		resetView,
		handleWheel,
		handlePointerDown,
		handlePointerMove,
		handlePointerUp,
		handlePointerCancel,
		boardPointFromClient,
	} = useBoardViewport()

	const staticCacheRef = useRef<BoardStaticCache | null>(null)
	const placementScalesRef = useRef(placementScales)
	const animatingKeysRef = useRef(animatingKeys)
	placementScalesRef.current = placementScales
	animatingKeysRef.current = animatingKeys
	const drawOffset = getBoardDrawOffset()

	const drawFrame = useCallback(
		(pulsePhase: number) => {
			const canvas = canvasRef.current
			if (!canvas || !board || viewportSize.width <= 0) return
			const ctx = canvas.getContext("2d")
			if (!ctx) return
			const assets = buildAssets()
			if (!assets) return

			const dpr = canvas.width / viewportSize.width
			const vpW = viewportSize.width
			const vpH = viewportSize.height
			const currentView = viewRef.current

			const renderParams = {
				hexSize: BOARD_HEX_SIZE,
				offsetX: drawOffset.offsetX,
				offsetY: drawOffset.offsetY,
				board,
				gameState,
				highlightIntersections,
				highlightEdges,
			}
			const positions = intersectionPositions(BOARD_HEX_SIZE)

			const contentKey = boardStaticContentKey({
				board,
				gameState,
				highlightIntersections,
				highlightEdges,
				assetsReady,
			})
			const animKeys = animatingKeysRef.current
			const excludeAnimKeys = animatingKeysSignature(animKeys)

			staticCacheRef.current = rebuildBoardStaticCache(
				staticCacheRef.current,
				dpr,
				contentKey,
				excludeAnimKeys,
				renderParams,
				assets,
				animKeys,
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
					drawAnimatingPlacementOverlay(
						ctx,
						renderParams,
						assets,
						placementScalesRef.current,
						animKeys,
					)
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
			assetsReady,
			canvasRef,
			viewRef,
		],
	)

	useEffect(() => {
		const needsPulseLoop = () =>
			(selectableHexes?.length ?? 0) + (selectableEdges?.length ?? 0) > 0 ||
			animatingKeysRef.current.size > 0

		if (!needsPulseLoop()) {
			drawFrame(0)
			return
		}

		const pulseStart = performance.now()
		let frameId = 0
		const loop = (now: number) => {
			if (!needsPulseLoop()) {
				drawFrame(0)
				return
			}
			const pulsePhase = ((now - pulseStart) % ROBBER_TARGET_PULSE_MS) / ROBBER_TARGET_PULSE_MS
			drawFrame(pulsePhase)
			frameId = requestAnimationFrame(loop)
		}
		drawFrame(0)
		frameId = requestAnimationFrame(loop)
		return () => cancelAnimationFrame(frameId)
	}, [drawFrame, selectableHexes, selectableEdges, animatingKeys.size, view])

	const runPickAtClient = (clientX: number, clientY: number) => {
		if (!board || viewportSize.width <= 0) return
		const pt = boardPointFromClient(clientX, clientY)
		if (!pt) return
		const { x, y } = pt
		const positions = intersectionPositions(BOARD_HEX_SIZE)

		if (selectableHexes && selectableHexes.length > 0 && onHexClick) {
			const hexId = pickHex(x, y, BOARD_HEX_SIZE, selectableHexes)
			if (hexId >= 0) {
				onHexClick(hexId)
				return
			}
		}

		const edgePickList = selectableEdges ?? (highlightEdges.length > 0 ? highlightEdges : null)
		if (edgePickList && edgePickList.length > 0 && onEdgeClick) {
			const edgeId = pickEdge(x, y, positions, edgePickList)
			if (edgeId >= 0) {
				onEdgeClick(edgeId)
				return
			}
		}

		if (onIntersectionClick) {
			const intPickList =
				selectableIntersections ??
				(highlightIntersections.length > 0 ? highlightIntersections : null)
			const candidates = intPickList ?? allIntersectionIds()
			const intersectionId = pickIntersection(x, y, positions, candidates)
			if (intersectionId >= 0) onIntersectionClick(intersectionId)
		}
	}

	const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const pending = handlePointerUp(e)
		if (pending) runPickAtClient(pending.clientX, pending.clientY)
	}

	return (
		<div ref={viewportRef} className="h-full min-h-0 w-full min-w-0 touch-none">
			<canvas
				ref={canvasRef}
				className="block h-full w-full cursor-grab"
				onWheel={handleWheel}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={onPointerUp}
				onPointerCancel={handlePointerCancel}
				onDoubleClick={resetView}
			/>
		</div>
	)
}
