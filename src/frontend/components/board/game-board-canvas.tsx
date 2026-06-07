import type { PlayerPanelAnchor } from "@/frontend/components/board/pixi/types"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { useCallback, useEffect, useRef, useState } from "react"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	allIntersectionIds,
	pickEdge,
	pickHex,
	pickIntersection,
} from "@/frontend/components/board/board-pick"
import {
	createInitialBoardView,
	viewportToBoard,
	zoomAboutPoint,
	type BoardViewState,
} from "@/frontend/components/board/board-view-state"
import { createBoardScene, type BoardScene } from "@/frontend/components/board/pixi/board-scene"
import { boardStateToRenderSnapshot } from "@/frontend/components/board/pixi/board-scene-adapter"
import { useGameBoardAnimations } from "@/frontend/hooks/use-game-board-animations"
import { intersectionPositions } from "@/shared/game/topology/hexes"

const WHEEL_ZOOM_FACTOR = 1.08
const DRAG_CLICK_THRESHOLD_PX = 6

type GameBoardCanvasProps = {
	board: ReadonlyBoardSnapshot | null
	gameState: GamePublicState | null
	onIntersectionClick?: (id: number) => void
	onEdgeClick?: (id: number) => void
	onHexClick?: (hexId: number) => void
	highlightIntersections?: number[]
	highlightEdges?: number[]
	selectableIntersections?: number[]
	selectableEdges?: number[]
	selectableHexes?: number[]
	panelAnchorRefs?: React.RefObject<Map<string, HTMLDivElement | null>>
}

type DragState = {
	pointerId: number
	startClientX: number
	startClientY: number
	startPanX: number
	startPanY: number
	didPan: boolean
}

/** PixiJS board renderer mounted inside React. */
export function GameBoardCanvas({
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
	panelAnchorRefs,
}: GameBoardCanvasProps) {
	const viewportRef = useRef<HTMLDivElement>(null)
	const pixiHostRef = useRef<HTMLDivElement>(null)
	const sceneRef = useRef<BoardScene | null>(null)
	const [scene, setScene] = useState<BoardScene | null>(null)
	const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })
	const [view, setView] = useState<BoardViewState>({ panX: 0, panY: 0, zoom: 1 })
	const viewRef = useRef(view)
	viewRef.current = view
	const dragRef = useRef<DragState | null>(null)
	const pendingClickRef = useRef<{ clientX: number; clientY: number } | null>(null)
	const hasFittedViewRef = useRef(false)

	useGameBoardAnimations(scene, gameState)

	useEffect(() => {
		const host = pixiHostRef.current
		if (!host) return

		let cancelled = false
		let mountedScene: BoardScene | null = null

		void createBoardScene(host).then(created => {
			if (cancelled) {
				created.destroy()
				return
			}
			mountedScene = created
			sceneRef.current = created
			setScene(created)
		})

		return () => {
			cancelled = true
			mountedScene?.destroy()
			sceneRef.current = null
			setScene(null)
		}
	}, [])

	useEffect(() => {
		const el = viewportRef.current
		if (!el) return

		const measure = () => {
			const { width, height } = el.getBoundingClientRect()
			const w = Math.max(1, Math.floor(width))
			const h = Math.max(1, Math.floor(height))
			setViewportSize(prev =>
				prev.width === w && prev.height === h ? prev : { width: w, height: h },
			)
		}

		measure()
		const ro = new ResizeObserver(measure)
		ro.observe(el)
		return () => ro.disconnect()
	}, [])

	useEffect(() => {
		if (viewportSize.width <= 0 || viewportSize.height <= 0) return
		if (!hasFittedViewRef.current) {
			const initial = createInitialBoardView(viewportSize.width, viewportSize.height)
			setView(initial)
			sceneRef.current?.setView(initial)
			hasFittedViewRef.current = true
		}
		sceneRef.current?.resize(viewportSize)
	}, [viewportSize, scene])

	useEffect(() => {
		sceneRef.current?.setView(view)
	}, [view])

	useEffect(() => {
		if (!board || !gameState || !sceneRef.current) return
		const snapshot = boardStateToRenderSnapshot({
			board,
			gameState,
			selectableHexes,
			selectableEdges,
			selectableIntersections,
			highlightEdges,
			highlightIntersections,
		})
		sceneRef.current.renderState(snapshot)
	}, [
		board,
		gameState,
		selectableHexes,
		selectableEdges,
		selectableIntersections,
		highlightEdges,
		highlightIntersections,
		scene,
	])

	useEffect(() => {
		const sceneInstance = sceneRef.current
		const viewport = viewportRef.current
		const refs = panelAnchorRefs?.current
		if (!sceneInstance || !viewport || !refs) return

		const measureAnchors = () => {
			const map = panelAnchorRefs?.current
			if (!map) return
			const viewportRect = viewport.getBoundingClientRect()
			const anchors: PlayerPanelAnchor[] = []
			for (const [playerId, el] of map) {
				if (!el) continue
				const rect = el.getBoundingClientRect()
				anchors.push({
					playerId,
					x: rect.left + rect.width / 2 - viewportRect.left,
					y: rect.top + rect.height / 2 - viewportRect.top,
				})
			}
			sceneInstance.updatePanelAnchors(anchors)
		}

		measureAnchors()
		const ro = new ResizeObserver(measureAnchors)
		ro.observe(viewport)
		for (const el of refs.values()) {
			if (el) ro.observe(el)
		}
		return () => ro.disconnect()
	}, [panelAnchorRefs, scene, viewportSize.width, viewportSize.height])

	const boardPointFromClient = useCallback(
		(clientX: number, clientY: number) => {
			const viewport = viewportRef.current
			if (!viewport || viewportSize.width <= 0) return null
			const rect = viewport.getBoundingClientRect()
			const x = clientX - rect.left
			const y = clientY - rect.top
			return viewportToBoard(x, y, viewportSize.width, viewportSize.height, viewRef.current)
		},
		[viewportSize.width, viewportSize.height],
	)

	const runPickAtClient = useCallback(
		(clientX: number, clientY: number) => {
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
		},
		[
			board,
			viewportSize.width,
			boardPointFromClient,
			selectableHexes,
			onHexClick,
			selectableEdges,
			highlightEdges,
			onEdgeClick,
			onIntersectionClick,
			selectableIntersections,
			highlightIntersections,
		],
	)

	const resetView = useCallback(() => {
		if (viewportSize.width <= 0) return
		const next = createInitialBoardView(viewportSize.width, viewportSize.height)
		setView(next)
	}, [viewportSize.width, viewportSize.height])

	const handleWheel = useCallback(
		(e: React.WheelEvent) => {
			e.preventDefault()
			const viewport = viewportRef.current
			if (!viewport) return
			const rect = viewport.getBoundingClientRect()
			const sx = e.clientX - rect.left
			const sy = e.clientY - rect.top
			const factor = e.deltaY < 0 ? WHEEL_ZOOM_FACTOR : 1 / WHEEL_ZOOM_FACTOR
			setView(prev =>
				zoomAboutPoint(prev, sx, sy, viewportSize.width, viewportSize.height, prev.zoom * factor),
			)
		},
		[viewportSize.width, viewportSize.height],
	)

	const handlePointerDown = (e: React.PointerEvent) => {
		if (e.button !== 0) return
		dragRef.current = {
			pointerId: e.pointerId,
			startClientX: e.clientX,
			startClientY: e.clientY,
			startPanX: viewRef.current.panX,
			startPanY: viewRef.current.panY,
			didPan: false,
		}
		pendingClickRef.current = null
		e.currentTarget.setPointerCapture(e.pointerId)
	}

	const handlePointerMove = (e: React.PointerEvent) => {
		const drag = dragRef.current
		if (!drag || drag.pointerId !== e.pointerId) return
		const dx = e.clientX - drag.startClientX
		const dy = e.clientY - drag.startClientY
		if (!drag.didPan && Math.hypot(dx, dy) >= DRAG_CLICK_THRESHOLD_PX) {
			drag.didPan = true
		}
		if (drag.didPan) {
			setView(prev => ({ ...prev, panX: drag.startPanX + dx, panY: drag.startPanY + dy }))
		}
	}

	const handlePointerUp = (e: React.PointerEvent) => {
		const drag = dragRef.current
		if (!drag || drag.pointerId !== e.pointerId) return
		dragRef.current = null
		try {
			e.currentTarget.releasePointerCapture(e.pointerId)
		} catch {
			// ignore
		}
		if (!drag.didPan) {
			runPickAtClient(e.clientX, e.clientY)
		}
	}

	const handlePointerCancel = (e: React.PointerEvent) => {
		if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null
	}

	return (
		<div
			ref={viewportRef}
			className="h-full min-h-0 w-full min-w-0 touch-none"
			onWheel={handleWheel}
			onPointerDown={handlePointerDown}
			onPointerMove={handlePointerMove}
			onPointerUp={handlePointerUp}
			onPointerCancel={handlePointerCancel}
			onDoubleClick={resetView}
		>
			<div ref={pixiHostRef} className="block h-full w-full cursor-grab [&_canvas]:block" />
		</div>
	)
}
