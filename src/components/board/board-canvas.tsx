import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import type { Resource, Terrain } from "@/game/types"
import { useEffect, useRef, useState } from "react"
import {
	drawBoardPulses,
	drawBoardStatic,
	type BoardPieceImages,
	type BoardRenderAssets,
} from "@/components/board/board-draw"
import {
	BOARD_CANVAS_HEIGHT,
	BOARD_CANVAS_WIDTH,
	BOARD_HEX_SIZE,
	boardPx,
	CITY_ICON_SIZE,
	ROBBER_ICON_PX,
	SETTLEMENT_ICON_SIZE,
} from "@/components/board/board-layout"
import {
	allIntersectionIds,
	canvasPointFromClick,
	pickEdge,
	pickHex,
	pickIntersection,
} from "@/components/board/board-pick"
import { cityIconSvg, settlementIconSvg } from "@/components/game/icons/piece-icon-svgs"
import {
	PORT_SVG_VIEW_HEIGHT,
	PORT_SVG_VIEW_WIDTH,
	portSvgForType,
	portSvgKey,
} from "@/components/game/icons/port-svgs"
import { ROBBER_ICON_SVG } from "@/components/game/icons/robber-icon"
import { intersectionPositions } from "@/game/topology/hexes"
import { TERRAIN_IMAGE_URL } from "@/lib/game-image-assets"
import { loadImage } from "@/lib/load-image"
import { svgStringToImage } from "@/lib/svg-to-image"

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
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const terrainImagesRef = useRef<Map<Terrain, HTMLImageElement>>(new Map())
	const robberImageRef = useRef<HTMLImageElement | null>(null)
	const pieceImagesRef = useRef<Map<string, BoardPieceImages>>(new Map())
	const portImagesRef = useRef<Map<string, HTMLImageElement>>(new Map())
	const [assetsReady, setAssetsReady] = useState(0)

	useEffect(() => {
		let cancelled = false
		const terrainsWithImages = Object.keys(TERRAIN_IMAGE_URL) as Terrain[]

		void Promise.all([
			...terrainsWithImages.map(async t => {
				const url = TERRAIN_IMAGE_URL[t]
				const img = await loadImage(url)
				if (!cancelled) terrainImagesRef.current.set(t, img)
			}),
			svgStringToImage(ROBBER_ICON_SVG, ROBBER_ICON_PX, ROBBER_ICON_PX).then(img => {
				if (!cancelled) robberImageRef.current = img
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
		const missing = colors.filter(c => !pieceImagesRef.current.has(c))
		if (missing.length === 0) return

		void Promise.all(
			missing.map(async color => {
				const [settlement, city] = await Promise.all([
					svgStringToImage(settlementIconSvg(color), SETTLEMENT_ICON_SIZE, SETTLEMENT_ICON_SIZE),
					svgStringToImage(cityIconSvg(color), CITY_ICON_SIZE, CITY_ICON_SIZE),
				])
				return { color, settlement, city }
			}),
		).then(loaded => {
			if (cancelled) return
			for (const { color, settlement, city } of loaded) {
				pieceImagesRef.current.set(color, { settlement, city })
			}
			setAssetsReady(n => n + 1)
		})

		return () => {
			cancelled = true
		}
	}, [gameState])

	useEffect(() => {
		if (!board) return
		let cancelled = false
		const keys = new Set(board.ports.map(p => portSvgKey(p.type, p.resource as Resource | null)))
		const missing = [...keys].filter(k => !portImagesRef.current.has(k))
		if (missing.length === 0) return

		void Promise.all(
			missing.map(async key => {
				const [type, resourcePart] = key.startsWith("special_2:")
					? (["special_2", key.slice("special_2:".length)] as const)
					: (["generic_3", null] as const)
				const svg =
					type === "generic_3"
						? portSvgForType("generic_3", null)
						: portSvgForType("special_2", resourcePart as Resource)
				const img = await svgStringToImage(
					svg,
					boardPx(PORT_SVG_VIEW_WIDTH * 2),
					boardPx(PORT_SVG_VIEW_HEIGHT * 2),
				)
				return { key, img }
			}),
		).then(loaded => {
			if (cancelled) return
			for (const { key, img } of loaded) {
				portImagesRef.current.set(key, img)
			}
			setAssetsReady(n => n + 1)
		})

		return () => {
			cancelled = true
		}
	}, [board])

	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas || !board) return
		const ctx = canvas.getContext("2d")
		if (!ctx) return

		const renderParams = {
			hexSize: BOARD_HEX_SIZE,
			offsetX: canvas.width / 2,
			offsetY: canvas.height / 2,
			board,
			gameState,
			highlightIntersections,
			highlightEdges,
		}
		const assets: BoardRenderAssets = {
			terrainImages: terrainImagesRef.current,
			robberImage: robberImageRef.current,
			pieceImages: pieceImagesRef.current,
			portImages: portImagesRef.current,
		}
		const positions = intersectionPositions(BOARD_HEX_SIZE)

		const offscreen = document.createElement("canvas")
		offscreen.width = canvas.width
		offscreen.height = canvas.height
		const offCtx = offscreen.getContext("2d")
		if (!offCtx) return

		const blitWithPulses = (pulsePhase = 0) => {
			ctx.clearRect(0, 0, canvas.width, canvas.height)
			ctx.drawImage(offscreen, 0, 0)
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

		drawBoardStatic(offCtx, canvas.width, canvas.height, renderParams, assets)

		const pulseTargets = (selectableHexes?.length ?? 0) + (selectableEdges?.length ?? 0)
		if (pulseTargets === 0) {
			blitWithPulses(0)
			return
		}

		const pulseStart = performance.now()
		let frameId = 0
		const loop = (now: number) => {
			const pulsePhase = ((now - pulseStart) % ROBBER_TARGET_PULSE_MS) / ROBBER_TARGET_PULSE_MS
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

	return (
		<canvas
			ref={canvasRef}
			width={BOARD_CANVAS_WIDTH}
			height={BOARD_CANVAS_HEIGHT}
			className="w-full max-w-5xl cursor-crosshair drop-shadow-lg"
			onClick={handleClick}
		/>
	)
}
