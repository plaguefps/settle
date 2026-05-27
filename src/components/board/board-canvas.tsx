import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import type { Resource, Terrain } from "@/game/types"
import { useEffect, useRef, useState } from "react"
import { hexDrawDimensions } from "@/components/game/icons/hex-path"
import { numberTokenSvg } from "@/components/game/icons/number-token-svg"
import { cityIconSvg, settlementIconSvg } from "@/components/game/icons/piece-icon-svgs"
import {
	PORT_BOAT_SCREEN_WIDTH,
	PORT_SVG_VIEW_HEIGHT,
	PORT_SVG_VIEW_WIDTH,
	portSvgForType,
	portSvgKey,
} from "@/components/game/icons/port-svgs"
import { ROBBER_ICON_SVG } from "@/components/game/icons/robber-icon"
import { TERRAIN_HEX_SVGS } from "@/components/game/icons/terrain-hex-svgs"
import { computePortPlacement } from "@/game/board/port-placement"
import {
	hexCenter,
	HEX_COUNT,
	intersectionPositions,
	INTERSECTION_COUNT,
	EDGE_INTERSECTIONS,
	INTERSECTION_HEXES,
	isPlayableIntersection,
} from "@/game/topology/hexes"
import { GAME_CANVAS_OCEAN_BOTTOM, GAME_CANVAS_OCEAN_TOP } from "@/lib/game-theme"
import { svgStringToImage } from "@/lib/svg-to-image"

const HEX_PICK_RADIUS = 42
const HEX_IMG_HEIGHT = 120
const NUMBER_TOKEN_SIZE = 48
const STANDARD_NUMBERS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12] as const
const ROBBER_TARGET_PULSE_MS = 1200
const SETTLEMENT_ICON_SIZE = 24
const CITY_ICON_SIZE = 28
const DOCK_PLANK_COUNT = 4
/** Matches RoadIcon stroke width in its 24×24 viewBox. */
const ROAD_STROKE_WIDTH = 5

type PieceImages = {
	settlement: HTMLImageElement
	city: HTMLImageElement
}

type BoardCanvasProps = {
	board: BoardSnapshot | null
	gameState: GamePublicState | null
	onIntersectionClick?: (id: number) => void
	onEdgeClick?: (id: number) => void
	onHexClick?: (hexId: number) => void
	highlightIntersections?: number[]
	highlightEdges?: number[]
	/** When set, only these intersections are considered for onIntersectionClick. */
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
	const numberTokenImagesRef = useRef<Map<number, HTMLImageElement>>(new Map())
	const robberImageRef = useRef<HTMLImageElement | null>(null)
	const pieceImagesRef = useRef<Map<string, PieceImages>>(new Map())
	const portImagesRef = useRef<Map<string, HTMLImageElement>>(new Map())
	const [assetsReady, setAssetsReady] = useState(0)
	const hexSize = 50

	useEffect(() => {
		let cancelled = false
		const terrains = Object.keys(TERRAIN_HEX_SVGS) as Terrain[]

		void Promise.all([
			...terrains.map(async t => {
				const img = await svgStringToImage(TERRAIN_HEX_SVGS[t], HEX_IMG_HEIGHT, HEX_IMG_HEIGHT)
				if (!cancelled) terrainImagesRef.current.set(t, img)
			}),
			svgStringToImage(ROBBER_ICON_SVG, 36, 40).then(img => {
				if (!cancelled) robberImageRef.current = img
			}),
			...STANDARD_NUMBERS.map(async num => {
				const img = await svgStringToImage(
					numberTokenSvg(num, NUMBER_TOKEN_SIZE),
					NUMBER_TOKEN_SIZE,
					NUMBER_TOKEN_SIZE,
				)
				if (!cancelled) numberTokenImagesRef.current.set(num, img)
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
				const img = await svgStringToImage(svg, PORT_SVG_VIEW_WIDTH * 2, PORT_SVG_VIEW_HEIGHT * 2)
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

		const positions = intersectionPositions(hexSize)
		const offsetX = canvas.width / 2
		const offsetY = canvas.height / 2

		const offscreen = document.createElement("canvas")
		offscreen.width = canvas.width
		offscreen.height = canvas.height
		const offCtx = offscreen.getContext("2d")
		if (!offCtx) return

		const drawStatic = (target: CanvasRenderingContext2D) => {
			target.clearRect(0, 0, canvas.width, canvas.height)
			const oceanGrad = target.createRadialGradient(
				canvas.width / 2,
				canvas.height / 2,
				40,
				canvas.width / 2,
				canvas.height / 2,
				Math.max(canvas.width, canvas.height) * 0.65,
			)
			oceanGrad.addColorStop(0, GAME_CANVAS_OCEAN_TOP)
			oceanGrad.addColorStop(1, GAME_CANVAS_OCEAN_BOTTOM)
			target.fillStyle = oceanGrad
			target.fillRect(0, 0, canvas.width, canvas.height)

			const { w: hexW, h: hexH } = hexDrawDimensions(hexSize)

			for (let h = 0; h < HEX_COUNT; h++) {
				const center = hexCenter(h, hexSize)
				const cx = center.x + offsetX
				const cy = center.y + offsetY
				const terrain = (board.hexes[h]?.terrain ?? "desert") as Terrain
				const img = terrainImagesRef.current.get(terrain)
				if (img) {
					target.drawImage(img, cx - hexW / 2, cy - hexH / 2, hexW, hexH)
				} else {
					drawHex(target, cx, cy, hexSize, "#888")
				}

				const num = board.hexes[h]?.number
				if (num !== null && num !== undefined) {
					drawNumberToken(target, cx, cy, num, numberTokenImagesRef.current)
				}

				if (board.robberHexId === h && robberImageRef.current) {
					const r = robberImageRef.current
					target.drawImage(r, cx - 18, cy + 2, 36, 40)
				}
			}

			for (const port of board.ports) {
				drawPort(target, port, positions, offsetX, offsetY, hexSize, portImagesRef.current)
			}

			if (gameState) {
				for (const road of gameState.roads) {
					const color = gameState.players.find(p => p.userId === road.playerId)?.color ?? "#fff"
					drawEdge(target, road.edgeId, offsetX, offsetY, color, positions)
				}
				for (const building of gameState.buildings) {
					const pos = positions[building.intersectionId]
					if (!pos) continue
					const color = gameState.players.find(p => p.userId === building.playerId)?.color ?? "#fff"
					const pieces = pieceImagesRef.current.get(color)
					if (!pieces) continue
					const px = pos.x + offsetX
					const py = pos.y + offsetY
					if (building.kind === "settlement") {
						drawCenteredIcon(target, pieces.settlement, px, py, SETTLEMENT_ICON_SIZE)
					} else {
						drawCenteredIcon(target, pieces.city, px, py, CITY_ICON_SIZE)
					}
				}
			}

			for (const id of highlightIntersections) {
				const pos = positions[id]
				if (!pos) continue
				target.strokeStyle = "#fde047"
				target.lineWidth = 3
				target.beginPath()
				target.arc(pos.x + offsetX, pos.y + offsetY, 14, 0, Math.PI * 2)
				target.stroke()
			}

			for (const id of highlightEdges) {
				drawEdge(target, id, offsetX, offsetY, "#fde047", positions, true)
			}
		}

		const drawPulses = (pulsePhase: number) => {
			if (selectableHexes) {
				for (const hexId of selectableHexes) {
					const center = hexCenter(hexId, hexSize)
					drawTargetPulse(ctx, center.x + offsetX, center.y + offsetY, pulsePhase)
				}
			}

			if (selectableEdges) {
				for (const edgeId of selectableEdges) {
					const ends = EDGE_INTERSECTIONS[edgeId]
					if (!ends) continue
					const [a, b] = ends
					const pa = positions[a]
					const pb = positions[b]
					if (!pa || !pb) continue
					const mx = (pa.x + pb.x) / 2 + offsetX
					const my = (pa.y + pb.y) / 2 + offsetY
					drawTargetPulse(ctx, mx, my, pulsePhase)
				}
			}
		}

		const blitWithPulses = (pulsePhase = 0) => {
			ctx.clearRect(0, 0, canvas.width, canvas.height)
			ctx.drawImage(offscreen, 0, 0)
			drawPulses(pulsePhase)
		}

		drawStatic(offCtx)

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
		hexSize,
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
		const rect = canvas.getBoundingClientRect()
		const scaleX = canvas.width / rect.width
		const scaleY = canvas.height / rect.height
		const x = (e.clientX - rect.left) * scaleX - canvas.width / 2
		const y = (e.clientY - rect.top) * scaleY - canvas.height / 2

		const positions = intersectionPositions(hexSize)

		if (selectableHexes && selectableHexes.length > 0 && onHexClick) {
			let closestHex = -1
			let closestHexDist = HEX_PICK_RADIUS
			for (const hexId of selectableHexes) {
				const center = hexCenter(hexId, hexSize)
				const d = Math.hypot(center.x - x, center.y - y)
				if (d < closestHexDist) {
					closestHexDist = d
					closestHex = hexId
				}
			}
			if (closestHex >= 0) {
				onHexClick(closestHex)
				return
			}
		}

		const edgePickList = selectableEdges ?? (highlightEdges.length > 0 ? highlightEdges : null)
		if (edgePickList && edgePickList.length > 0 && onEdgeClick) {
			let closestEdge = -1
			let closestEdgeDist = 12
			for (const edgeId of edgePickList) {
				const ends = EDGE_INTERSECTIONS[edgeId]
				if (!ends) continue
				const [a, b] = ends
				const pa = positions[a]
				const pb = positions[b]
				if (!pa || !pb) continue
				const d = distanceToSegment(x, y, pa.x, pa.y, pb.x, pb.y)
				if (d < closestEdgeDist) {
					closestEdgeDist = d
					closestEdge = edgeId
				}
			}
			if (closestEdge >= 0) {
				onEdgeClick?.(closestEdge)
				return
			}
		}

		if (onIntersectionClick) {
			const intPickList =
				selectableIntersections ??
				(highlightIntersections.length > 0 ? highlightIntersections : null)
			let closestInt = -1
			let closestDist = 20
			const candidates =
				intPickList ??
				Array.from({ length: INTERSECTION_COUNT }, (_, intersectionId) => intersectionId)
			for (const intersectionId of candidates) {
				if (!isPlayableIntersection(intersectionId, INTERSECTION_HEXES)) continue
				const pos = positions[intersectionId]
				if (!pos) continue
				const d = Math.hypot(pos.x - x, pos.y - y)
				if (d < closestDist) {
					closestDist = d
					closestInt = intersectionId
				}
			}
			if (closestInt >= 0) {
				onIntersectionClick(closestInt)
			}
		}
	}

	return (
		<canvas
			ref={canvasRef}
			width={800}
			height={700}
			className="w-full max-w-5xl cursor-crosshair drop-shadow-lg"
			onClick={handleClick}
		/>
	)
}

function drawNumberToken(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	num: number,
	images: Map<number, HTMLImageElement>,
) {
	const img = images.get(num)
	const half = NUMBER_TOKEN_SIZE / 2
	if (img) {
		ctx.drawImage(img, cx - half, cy - half - 4, NUMBER_TOKEN_SIZE, NUMBER_TOKEN_SIZE)
		return
	}
	ctx.beginPath()
	ctx.arc(cx, cy - 4, 17, 0, Math.PI * 2)
	ctx.fillStyle = "#f8f8f0"
	ctx.fill()
	ctx.fillStyle = "#222"
	ctx.font = "bold 16px serif"
	ctx.textAlign = "center"
	ctx.textBaseline = "middle"
	ctx.fillText(String(num), cx, cy - 6)
}

function distanceToSegment(
	px: number,
	py: number,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
): number {
	const dx = x2 - x1
	const dy = y2 - y1
	const lenSq = dx * dx + dy * dy
	if (lenSq === 0) return Math.hypot(px - x1, py - y1)
	const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq))
	const projX = x1 + t * dx
	const projY = y1 + t * dy
	return Math.hypot(px - projX, py - projY)
}

/** phase 0–1, one full pulse per cycle */
function drawTargetPulse(ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number) {
	const t = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2)
	const radius = 8 + t * 10
	const alpha = 0.35 + t * 0.55
	ctx.strokeStyle = `rgba(217, 168, 55, ${alpha})`
	ctx.lineWidth = 3
	ctx.beginPath()
	ctx.arc(cx, cy, radius, 0, Math.PI * 2)
	ctx.stroke()
}

function drawPort(
	ctx: CanvasRenderingContext2D,
	port: BoardSnapshot["ports"][number],
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	hexSize: number,
	images: Map<string, HTMLImageElement>,
) {
	const placement = computePortPlacement(port.intersectionIds, positions, hexSize)
	if (!placement) return

	const { leftX, leftY, rightX, rightY, boatX, boatY, scale } = placement
	const bx = boatX + offsetX
	const by = boatY + offsetY

	drawDockPier(ctx, leftX + offsetX, leftY + offsetY, bx, by, scale)
	drawDockPier(ctx, rightX + offsetX, rightY + offsetY, bx, by, scale)

	const key = portSvgKey(port.type, port.resource as Resource | null)
	const img = images.get(key)
	if (!img) return

	// Upright on screen so ratio and resource stay readable; docks handle coast angle.
	const w = PORT_BOAT_SCREEN_WIDTH * scale
	const h = w * (PORT_SVG_VIEW_HEIGHT / PORT_SVG_VIEW_WIDTH)
	ctx.drawImage(img, bx - w / 2, by - h / 2, w, h)
}

function drawDockPier(
	ctx: CanvasRenderingContext2D,
	shoreX: number,
	shoreY: number,
	boatX: number,
	boatY: number,
	scale: number,
) {
	const dx = boatX - shoreX
	const dy = boatY - shoreY
	const len = Math.hypot(dx, dy) || 1
	const ux = dx / len
	const uy = dy / len
	const px = -uy
	const py = ux
	const plankLen = len * 0.92
	const spacing = 2.8 * scale
	const strokeW = 2.5 * scale

	ctx.strokeStyle = "#8b6914"
	ctx.lineCap = "round"

	for (let i = 0; i < DOCK_PLANK_COUNT; i++) {
		const t = (i - (DOCK_PLANK_COUNT - 1) / 2) * spacing
		const startX = shoreX + px * t
		const startY = shoreY + py * t
		const endX = startX + ux * plankLen
		const endY = startY + uy * plankLen
		ctx.lineWidth = strokeW
		ctx.beginPath()
		ctx.moveTo(startX, startY)
		ctx.lineTo(endX, endY)
		ctx.stroke()
	}
}

function drawHex(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
	ctx.beginPath()
	for (let i = 0; i < 6; i++) {
		const angle = ((60 * i - 30) * Math.PI) / 180
		const px = x + size * Math.cos(angle)
		const py = y + size * Math.sin(angle)
		if (i === 0) ctx.moveTo(px, py)
		else ctx.lineTo(px, py)
	}
	ctx.closePath()
	ctx.fillStyle = color
	ctx.fill()
}

function drawCenteredIcon(
	ctx: CanvasRenderingContext2D,
	img: HTMLImageElement,
	cx: number,
	cy: number,
	size: number,
) {
	const half = size / 2
	ctx.drawImage(img, cx - half, cy - half, size, size)
}

function drawEdge(
	ctx: CanvasRenderingContext2D,
	edgeId: number,
	offsetX: number,
	offsetY: number,
	color: string,
	positions: { x: number; y: number }[],
	highlight = false,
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

	ctx.lineCap = "round"
	if (!highlight) {
		ctx.strokeStyle = "rgba(0,0,0,0.35)"
		ctx.lineWidth = ROAD_STROKE_WIDTH + 3
		ctx.beginPath()
		ctx.moveTo(x1, y1)
		ctx.lineTo(x2, y2)
		ctx.stroke()
	}

	ctx.strokeStyle = color
	ctx.lineWidth = highlight ? 4 : ROAD_STROKE_WIDTH
	ctx.beginPath()
	ctx.moveTo(x1, y1)
	ctx.lineTo(x2, y2)
	ctx.stroke()

	if (!highlight) {
		ctx.strokeStyle = "rgba(255,255,255,0.25)"
		ctx.lineWidth = 1.5
		ctx.beginPath()
		ctx.moveTo(x1, y1)
		ctx.lineTo(x2, y2)
		ctx.stroke()
	}
}
