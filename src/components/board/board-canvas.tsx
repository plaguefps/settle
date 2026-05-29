import type { BoardPieceImages, BoardRenderAssets } from "@/components/board/board-draw-types"
import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import type { Resource, Terrain } from "@/game/types"
import { useCallback, useEffect, useRef, useState } from "react"
import { BOARD_CANVAS_HEIGHT, BOARD_CANVAS_WIDTH } from "@/components/board/board-bounds"
import { drawBoardPulses, drawBoardStatic } from "@/components/board/board-draw"
import {
	BOARD_HEX_SIZE,
	CITY_ICON_SIZE,
	SETTLEMENT_ICON_SIZE,
} from "@/components/board/board-layout"
import {
	allIntersectionIds,
	canvasPointFromClick,
	pickEdge,
	pickHex,
	pickIntersection,
} from "@/components/board/board-pick"
import {
	cityPieceSvg,
	roadSegmentSvg,
	settlementPieceSvg,
} from "@/components/board/board-piece-svgs"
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

function useCanvasDpi(canvasRef: React.RefObject<HTMLCanvasElement | null>) {
	const [dpr, setDpr] = useState(1)

	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas) return

		const apply = () => {
			const next = Math.min(window.devicePixelRatio || 1, 2.5)
			setDpr(next)
			canvas.width = Math.round(BOARD_CANVAS_WIDTH * next)
			canvas.height = Math.round(BOARD_CANVAS_HEIGHT * next)
		}

		apply()
		window.addEventListener("resize", apply)
		return () => window.removeEventListener("resize", apply)
	}, [canvasRef])

	return dpr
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
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const dpr = useCanvasDpi(canvasRef)
	const terrainImagesRef = useRef<Map<Terrain, HTMLImageElement>>(new Map())
	const resourceImagesRef = useRef<Map<Resource, HTMLImageElement>>(new Map())
	const robberImageRef = useRef<HTMLImageElement | null>(null)
	const numberTokenImageRef = useRef<HTMLImageElement | null>(null)
	const pieceImagesRef = useRef<Map<string, BoardPieceImages>>(new Map())
	const roadImagesRef = useRef<Map<string, HTMLImageElement>>(new Map())
	const highlightRoadRef = useRef<HTMLImageElement | null>(null)
	const [assetsReady, setAssetsReady] = useState(0)
	const getPlacementScales = usePlacementPop(gameState)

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

	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas || !board) return
		const ctx = canvas.getContext("2d")
		if (!ctx) return
		const assets = buildAssets()
		if (!assets) return

		const logicalW = BOARD_CANVAS_WIDTH
		const logicalH = BOARD_CANVAS_HEIGHT

		const renderParams = {
			hexSize: BOARD_HEX_SIZE,
			offsetX: logicalW / 2,
			offsetY: logicalH / 2,
			board,
			gameState,
			highlightIntersections,
			highlightEdges,
		}
		const positions = intersectionPositions(BOARD_HEX_SIZE)
		const placementScales = getPlacementScales()

		const offscreen = document.createElement("canvas")
		offscreen.width = canvas.width
		offscreen.height = canvas.height
		const offCtx = offscreen.getContext("2d")
		if (!offCtx) return

		const blitWithPulses = (pulsePhase = 0) => {
			ctx.setTransform(1, 0, 0, 1, 0, 0)
			ctx.clearRect(0, 0, canvas.width, canvas.height)
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
			ctx.drawImage(offscreen, 0, 0, logicalW, logicalH)
			drawBoardPulses(
				ctx,
				BOARD_HEX_SIZE,
				renderParams.offsetX,
				renderParams.offsetY,
				positions,
				selectableHexes,
				selectableEdges,
				pulsePhase,
			)
		}

		offCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
		drawBoardStatic(offCtx, logicalW, logicalH, renderParams, assets, placementScales)

		const pulseTargets = (selectableHexes?.length ?? 0) + (selectableEdges?.length ?? 0)
		const needsAnimationLoop = () => pulseTargets > 0 || getPlacementScales().size > 0

		if (!needsAnimationLoop()) {
			blitWithPulses(0)
			return
		}

		const pulseStart = performance.now()
		let frameId = 0
		const loop = (now: number) => {
			if (!needsAnimationLoop()) {
				offCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
				drawBoardStatic(offCtx, logicalW, logicalH, renderParams, assets)
				blitWithPulses(0)
				return
			}
			const pulsePhase = ((now - pulseStart) % ROBBER_TARGET_PULSE_MS) / ROBBER_TARGET_PULSE_MS
			offCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
			drawBoardStatic(offCtx, logicalW, logicalH, renderParams, assets, getPlacementScales())
			blitWithPulses(pulsePhase)
			frameId = requestAnimationFrame(loop)
		}
		blitWithPulses(0)
		frameId = requestAnimationFrame(loop)
		return () => cancelAnimationFrame(frameId)
	}, [
		board,
		gameState,
		highlightIntersections,
		highlightEdges,
		selectableIntersections,
		selectableEdges,
		selectableHexes,
		assetsReady,
		buildAssets,
		getPlacementScales,
		dpr,
	])

	const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
		if (!board) return
		const canvas = canvasRef.current
		if (!canvas) return
		const { x, y } = canvasPointFromClick(canvas, e.clientX, e.clientY)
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

	const aspect = BOARD_CANVAS_WIDTH / BOARD_CANVAS_HEIGHT

	return (
		<div className="@container flex h-full min-h-0 w-full min-w-0 items-center justify-center">
			<canvas
				ref={canvasRef}
				className="block cursor-crosshair drop-shadow-2xl"
				style={{
					width: `min(100cqw, calc(100cqh * ${aspect}))`,
					height: `min(100cqh, calc(100cqw / ${aspect}))`,
				}}
				onClick={handleClick}
			/>
		</div>
	)
}
