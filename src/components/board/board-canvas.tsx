import type { BoardPieceImages, BoardRenderAssets } from "@/components/board/board-draw-types"
import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import type { Resource, Terrain } from "@/game/types"
import { useCallback, useEffect, useRef, useState } from "react"
import {
	BOARD_CANVAS_HEIGHT,
	BOARD_CANVAS_WIDTH,
	getBoardDrawOffset,
} from "@/components/board/board-bounds"
import { drawBoardPulses, drawBoardStatic } from "@/components/board/board-draw"
import {
	BOARD_HEX_SIZE,
	CITY_ICON_SIZE,
	SETTLEMENT_ICON_SIZE,
} from "@/components/board/board-layout"
import {
	allIntersectionIds,
	pickEdge,
	pickHex,
	pickIntersection,
	viewportPointFromClient,
} from "@/components/board/board-pick"
import {
	cityPieceSvg,
	roadSegmentSvg,
	settlementPieceSvg,
} from "@/components/board/board-piece-svgs"
import {
	applyBoardViewTransform,
	createInitialBoardView,
	type BoardViewState,
	viewportToBoard,
	zoomAboutPoint,
} from "@/components/board/board-view-state"
import { usePlacementPop } from "@/components/board/use-placement-pop"
import { intersectionPositions } from "@/game/topology/hexes"
import {
	BOARD_NUMBER_TOKEN_URL,
	BOARD_ROBBER_URL,
	RESOURCE_IMAGE_URL,
	TERRAIN_IMAGE_URL,
} from "@/lib/game-image-assets"
import { loadImage } from "@/lib/load-image"
import { svgStringToImage } from "@/lib/svg-to-image"

const ROBBER_TARGET_PULSE_MS = 1200
const HIGHLIGHT_ROAD_COLOR = "#fde047"
const WHEEL_ZOOM_FACTOR = 1.08
const DRAG_CLICK_THRESHOLD_PX = 6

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

type DragState = {
	pointerId: number
	startClientX: number
	startClientY: number
	startPanX: number
	startPanY: number
	didPan: boolean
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
	const viewportRef = useRef<HTMLDivElement>(null)
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 })
	const [view, setView] = useState<BoardViewState>({ panX: 0, panY: 0, zoom: 1 })
	const viewRef = useRef(view)
	viewRef.current = view

	const dragRef = useRef<DragState | null>(null)
	const pendingClickRef = useRef<{ clientX: number; clientY: number } | null>(null)

	const terrainImagesRef = useRef<Map<Terrain, HTMLImageElement>>(new Map())
	const resourceImagesRef = useRef<Map<Resource, HTMLImageElement>>(new Map())
	const robberImageRef = useRef<HTMLImageElement | null>(null)
	const numberTokenImageRef = useRef<HTMLImageElement | null>(null)
	const pieceImagesRef = useRef<Map<string, BoardPieceImages>>(new Map())
	const roadImagesRef = useRef<Map<string, HTMLImageElement>>(new Map())
	const highlightRoadRef = useRef<HTMLImageElement | null>(null)
	const [assetsReady, setAssetsReady] = useState(0)
	const getPlacementScales = usePlacementPop(gameState)

	const drawOffset = getBoardDrawOffset()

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
		setView(createInitialBoardView(viewportSize.width, viewportSize.height))
	}, [viewportSize.width, viewportSize.height])

	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas || viewportSize.width <= 0) return
		const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
		canvas.width = Math.round(viewportSize.width * dpr)
		canvas.height = Math.round(viewportSize.height * dpr)
	}, [viewportSize])

	useEffect(() => {
		let cancelled = false
		const terrainsWithImages = Object.keys(TERRAIN_IMAGE_URL) as Terrain[]
		const resourcesWithImages = Object.keys(RESOURCE_IMAGE_URL) as Resource[]

		void Promise.all([
			...terrainsWithImages.map(async t => {
				const img = await loadImage(TERRAIN_IMAGE_URL[t])
				if (!cancelled) terrainImagesRef.current.set(t, img)
			}),
			...resourcesWithImages.map(async r => {
				const img = await loadImage(RESOURCE_IMAGE_URL[r])
				if (!cancelled) resourceImagesRef.current.set(r, img)
			}),
			loadImage(BOARD_ROBBER_URL).then(img => {
				if (!cancelled) robberImageRef.current = img
			}),
			loadImage(BOARD_NUMBER_TOKEN_URL).then(img => {
				if (!cancelled) numberTokenImageRef.current = img
			}),
			svgStringToImage(roadSegmentSvg(HIGHLIGHT_ROAD_COLOR), 100, 10).then(img => {
				if (!cancelled) highlightRoadRef.current = img
			}),
		]).then(() => {
			if (!cancelled) setAssetsReady(n => n + 1)
		})

		return () => {
			cancelled = true
		}
	}, [])

	useEffect(() => {
		if (!gameState) return
		let cancelled = false
		const colors = [...new Set(gameState.players.map(p => p.color))]
		const missingPieces = colors.filter(c => !pieceImagesRef.current.has(c))
		const missingRoads = colors.filter(c => !roadImagesRef.current.has(c))

		const tasks: Promise<void>[] = []

		if (missingPieces.length > 0) {
			tasks.push(
				Promise.all(
					missingPieces.map(async color => {
						const [settlement, city] = await Promise.all([
							svgStringToImage(
								settlementPieceSvg(color),
								SETTLEMENT_ICON_SIZE * 2,
								SETTLEMENT_ICON_SIZE * 2,
							),
							svgStringToImage(cityPieceSvg(color), CITY_ICON_SIZE * 2, CITY_ICON_SIZE * 2),
						])
						pieceImagesRef.current.set(color, { settlement, city })
					}),
				).then(() => undefined),
			)
		}

		if (missingRoads.length > 0) {
			tasks.push(
				Promise.all(
					missingRoads.map(async color => {
						const img = await svgStringToImage(roadSegmentSvg(color), 200, 20)
						roadImagesRef.current.set(color, img)
					}),
				).then(() => undefined),
			)
		}

		if (tasks.length === 0) return

		void Promise.all(tasks).then(() => {
			if (!cancelled) setAssetsReady(n => n + 1)
		})

		return () => {
			cancelled = true
		}
	}, [gameState])

	const buildAssets = useCallback((): BoardRenderAssets | null => {
		if (!highlightRoadRef.current) return null
		return {
			terrainImages: terrainImagesRef.current,
			resourceImages: resourceImagesRef.current,
			robberImage: robberImageRef.current,
			numberTokenImage: numberTokenImageRef.current,
			pieceImages: pieceImagesRef.current,
			roadImages: roadImagesRef.current,
			highlightRoadImage: highlightRoadRef.current,
		}
	}, [])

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

			const offscreen = document.createElement("canvas")
			offscreen.width = Math.round(BOARD_CANVAS_WIDTH * dpr)
			offscreen.height = Math.round(BOARD_CANVAS_HEIGHT * dpr)
			const offCtx = offscreen.getContext("2d")
			if (!offCtx) return

			offCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
			drawBoardStatic(
				offCtx,
				BOARD_CANVAS_WIDTH,
				BOARD_CANVAS_HEIGHT,
				renderParams,
				assets,
				getPlacementScales(),
			)

			ctx.setTransform(1, 0, 0, 1, 0, 0)
			ctx.clearRect(0, 0, canvas.width, canvas.height)
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

			ctx.save()
			applyBoardViewTransform(ctx, vpW, vpH, currentView)
			ctx.shadowColor = "rgba(0, 0, 0, 0.42)"
			ctx.shadowBlur = 32
			ctx.shadowOffsetY = 16
			ctx.drawImage(offscreen, 0, 0, BOARD_CANVAS_WIDTH, BOARD_CANVAS_HEIGHT)
			ctx.restore()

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
			getPlacementScales,
		],
	)

	useEffect(() => {
		const needsPulseLoop = () =>
			(selectableHexes?.length ?? 0) + (selectableEdges?.length ?? 0) > 0 ||
			getPlacementScales().size > 0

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
	}, [drawFrame, selectableHexes, selectableEdges, assetsReady, getPlacementScales, view])

	const clientToViewport = (clientX: number, clientY: number) => {
		const canvas = canvasRef.current
		if (!canvas) return null
		return viewportPointFromClient(canvas, clientX, clientY, viewportSize.width)
	}

	const runPickAtClient = (clientX: number, clientY: number) => {
		if (!board || viewportSize.width <= 0) return
		const pt = clientToViewport(clientX, clientY)
		if (!pt) return

		const { x, y } = viewportToBoard(
			pt.x,
			pt.y,
			viewportSize.width,
			viewportSize.height,
			viewRef.current,
		)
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

	const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
		e.preventDefault()
		const pt = clientToViewport(e.clientX, e.clientY)
		if (!pt || viewportSize.width <= 0) return

		const delta = e.deltaY < 0 ? WHEEL_ZOOM_FACTOR : 1 / WHEEL_ZOOM_FACTOR
		setView(prev =>
			zoomAboutPoint(prev, pt.x, pt.y, viewportSize.width, viewportSize.height, prev.zoom * delta),
		)
	}

	const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
		if (e.button !== 0 && e.button !== 1) return
		const canvas = canvasRef.current
		if (!canvas) return

		e.preventDefault()
		canvas.setPointerCapture(e.pointerId)
		dragRef.current = {
			pointerId: e.pointerId,
			startClientX: e.clientX,
			startClientY: e.clientY,
			startPanX: viewRef.current.panX,
			startPanY: viewRef.current.panY,
			didPan: false,
		}
		pendingClickRef.current = e.button === 0 ? { clientX: e.clientX, clientY: e.clientY } : null
		canvas.style.cursor = "grabbing"
	}

	const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const drag = dragRef.current
		if (!drag || drag.pointerId !== e.pointerId) return

		const canvas = canvasRef.current
		if (!canvas) return

		const rect = canvas.getBoundingClientRect()
		const scale = rect.width > 0 ? canvas.width / rect.width : 1
		const dpr = viewportSize.width > 0 ? canvas.width / viewportSize.width : 1
		const dx = ((e.clientX - drag.startClientX) * scale) / dpr
		const dy = ((e.clientY - drag.startClientY) * scale) / dpr

		if (
			!drag.didPan &&
			Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) >
				DRAG_CLICK_THRESHOLD_PX
		) {
			drag.didPan = true
			pendingClickRef.current = null
		}

		if (!drag.didPan) return

		setView(prev => ({ ...prev, panX: drag.startPanX + dx, panY: drag.startPanY + dy }))
	}

	const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const drag = dragRef.current
		if (!drag || drag.pointerId !== e.pointerId) return

		const canvas = canvasRef.current
		if (canvas) {
			canvas.releasePointerCapture(e.pointerId)
			canvas.style.cursor = "grab"
		}

		const pending = pendingClickRef.current
		dragRef.current = null
		pendingClickRef.current = null

		if (pending && !drag.didPan) {
			runPickAtClient(pending.clientX, pending.clientY)
		}
	}

	const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
		if (dragRef.current?.pointerId !== e.pointerId) return
		dragRef.current = null
		pendingClickRef.current = null
		const canvas = canvasRef.current
		if (canvas) canvas.style.cursor = "grab"
	}

	const handleDoubleClick = () => {
		if (viewportSize.width <= 0) return
		setView(createInitialBoardView(viewportSize.width, viewportSize.height))
	}

	return (
		<div ref={viewportRef} className="h-full min-h-0 w-full min-w-0 touch-none">
			<canvas
				ref={canvasRef}
				className="block h-full w-full cursor-grab"
				onWheel={handleWheel}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				onPointerCancel={handlePointerCancel}
				onDoubleClick={handleDoubleClick}
			/>
		</div>
	)
}
