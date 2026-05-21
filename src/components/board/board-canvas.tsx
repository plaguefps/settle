import { useEffect, useRef, useState } from "react"
import { TERRAIN_HEX_SVGS } from "@/components/game/icons/terrain-hex-svgs"
import { ROBBER_ICON_SVG } from "@/components/game/icons/robber-icon"
import { NUMBER_PIPS } from "@/lib/game-theme"
import { svgStringToImage } from "@/lib/svg-to-image"
import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import type { Terrain } from "@/game/types"
import {
	hexCenter,
	HEX_COUNT,
	intersectionPositions,
	INTERSECTION_COUNT,
	EDGE_INTERSECTIONS,
	INTERSECTION_HEXES,
	isPlayableIntersection,
} from "@/game/topology/hexes"

const HEX_PICK_RADIUS = 42
const HEX_IMG_SIZE = 100

type BoardCanvasProps = {
	board: BoardSnapshot | null
	gameState: GamePublicState | null
	onIntersectionClick?: (id: number) => void
	onEdgeClick?: (id: number) => void
	onHexClick?: (hexId: number) => void
	highlightIntersections?: number[]
	highlightEdges?: number[]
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
	selectableEdges,
	selectableHexes,
}: BoardCanvasProps) {
	const canvasRef = useRef<HTMLCanvasElement>(null)
	const terrainImagesRef = useRef<Map<Terrain, HTMLImageElement>>(new Map())
	const robberImageRef = useRef<HTMLImageElement | null>(null)
	const [assetsReady, setAssetsReady] = useState(0)
	const hexSize = 50

	useEffect(() => {
		let cancelled = false
		const terrains = Object.keys(TERRAIN_HEX_SVGS) as Terrain[]

		Promise.all([
			...terrains.map(async (t) => {
				const img = await svgStringToImage(TERRAIN_HEX_SVGS[t], HEX_IMG_SIZE, (HEX_IMG_SIZE * 86.6) / 100)
				if (!cancelled) terrainImagesRef.current.set(t, img)
			}),
			svgStringToImage(ROBBER_ICON_SVG, 32, 32).then((img) => {
				if (!cancelled) robberImageRef.current = img
			}),
		]).then(() => {
			if (!cancelled) setAssetsReady((n) => n + 1)
		})

		return () => {
			cancelled = true
		}
	}, [])

	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas || !board) return
		const ctx = canvas.getContext("2d")
		if (!ctx) return

		const positions = intersectionPositions(hexSize)
		const offsetX = canvas.width / 2
		const offsetY = canvas.height / 2

		ctx.clearRect(0, 0, canvas.width, canvas.height)
		ctx.fillStyle = "#1a4d7a"
		ctx.fillRect(0, 0, canvas.width, canvas.height)

		// Shoreline hint
		ctx.strokeStyle = "#5a9fd4"
		ctx.lineWidth = 4
		ctx.globalAlpha = 0.4
		for (let h = 0; h < HEX_COUNT; h++) {
			const center = hexCenter(h, hexSize)
			drawHexOutline(ctx, center.x + offsetX, center.y + offsetY, hexSize + 4)
		}
		ctx.globalAlpha = 1

		for (let h = 0; h < HEX_COUNT; h++) {
			const center = hexCenter(h, hexSize)
			const cx = center.x + offsetX
			const cy = center.y + offsetY
			const terrain = (board.hexes[h]?.terrain ?? "desert") as Terrain
			const img = terrainImagesRef.current.get(terrain)
			if (img) {
				const w = (hexSize - 2) * 2
				const hh = w * 0.866
				ctx.drawImage(img, cx - w / 2, cy - hh / 2, w, hh)
			} else {
				drawHex(ctx, cx, cy, hexSize - 2, "#888")
			}

			const num = board.hexes[h]?.number
			if (num !== null && num !== undefined) {
				drawNumberToken(ctx, cx, cy, num)
			}

			if (board.robberHexId === h && robberImageRef.current) {
				const r = robberImageRef.current
				ctx.drawImage(r, cx - 16, cy + 4, 32, 32)
			}
		}

		for (const port of board.ports) {
			const pos = positions[port.intersectionId]
			if (!pos) continue
			const px = pos.x + offsetX
			const py = pos.y + offsetY - 10
			ctx.fillStyle = "#3d6b8a"
			ctx.beginPath()
			ctx.arc(px, py, 14, 0, Math.PI * 2)
			ctx.fill()
			ctx.fillStyle = "#fff"
			ctx.font = "bold 9px sans-serif"
			ctx.textAlign = "center"
			ctx.textBaseline = "middle"
			const label =
				port.type === "generic_3"
					? "3:1"
					: `2:1 ${port.resource?.charAt(0).toUpperCase() ?? "?"}`
			ctx.fillText(label, px, py)
		}

		if (gameState) {
			for (const road of gameState.roads) {
				drawEdge(
					ctx,
					road.edgeId,
					offsetX,
					offsetY,
					gameState.players.find((p) => p.userId === road.playerId)?.color ?? "#fff",
					positions,
				)
			}
			for (const building of gameState.buildings) {
				const pos = positions[building.intersectionId]
				if (!pos) continue
				const color = gameState.players.find((p) => p.userId === building.playerId)?.color ?? "#fff"
				const px = pos.x + offsetX
				const py = pos.y + offsetY
				ctx.fillStyle = color
				ctx.strokeStyle = "#222"
				ctx.lineWidth = 1
				if (building.kind === "settlement") {
					ctx.beginPath()
					ctx.moveTo(px, py - 10)
					ctx.lineTo(px - 8, py + 6)
					ctx.lineTo(px + 8, py + 6)
					ctx.closePath()
					ctx.fill()
					ctx.stroke()
				} else {
					ctx.fillRect(px - 9, py - 10, 18, 16)
					ctx.strokeRect(px - 9, py - 10, 18, 16)
				}
			}
		}

		for (const id of highlightIntersections) {
			const pos = positions[id]
			if (!pos) continue
			ctx.strokeStyle = "#fde047"
			ctx.lineWidth = 3
			ctx.beginPath()
			ctx.arc(pos.x + offsetX, pos.y + offsetY, 14, 0, Math.PI * 2)
			ctx.stroke()
		}

		for (const id of highlightEdges) {
			drawEdge(ctx, id, offsetX, offsetY, "#fde047", positions, true)
		}

		if (selectableHexes) {
			for (const hexId of selectableHexes) {
				const center = hexCenter(hexId, hexSize)
				ctx.strokeStyle = "#fbbf24"
				ctx.lineWidth = 3
				drawHexOutline(ctx, center.x + offsetX, center.y + offsetY, hexSize - 2)
			}
		}
	}, [
		board,
		gameState,
		hexSize,
		highlightIntersections,
		highlightEdges,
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

		const edgePickList =
			selectableEdges ?? (highlightEdges.length > 0 ? highlightEdges : null)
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

		let closestInt = -1
		let closestDist = 20
		for (let i = 0; i < INTERSECTION_COUNT; i++) {
			if (!isPlayableIntersection(i, INTERSECTION_HEXES)) continue
			const pos = positions[i]
			if (!pos) continue
			const d = Math.hypot(pos.x - x, pos.y - y)
			if (d < closestDist) {
				closestDist = d
				closestInt = i
			}
		}
		if (closestInt >= 0) {
			onIntersectionClick?.(closestInt)
		}
	}

	return (
		<canvas
			ref={canvasRef}
			width={800}
			height={700}
			className="w-full max-w-5xl drop-shadow-lg cursor-crosshair"
			onClick={handleClick}
		/>
	)
}

function drawNumberToken(ctx: CanvasRenderingContext2D, cx: number, cy: number, num: number) {
	const isHot = num === 6 || num === 8
	const radius = isHot ? 20 : 17
	ctx.beginPath()
	ctx.arc(cx, cy - 4, radius, 0, Math.PI * 2)
	ctx.fillStyle = "#f8f8f0"
	ctx.fill()
	ctx.strokeStyle = "#ccc"
	ctx.lineWidth = 1
	ctx.stroke()
	ctx.fillStyle = isHot ? "#cc0000" : "#222"
	ctx.font = `bold ${isHot ? 20 : 17}px sans-serif`
	ctx.textAlign = "center"
	ctx.textBaseline = "middle"
	ctx.fillText(String(num), cx, cy - 6)

	const pips = NUMBER_PIPS[num] ?? 0
	if (pips > 0) {
		const dotR = 2
		const spacing = 5
		const startX = cx - ((pips - 1) * spacing) / 2
		ctx.fillStyle = isHot ? "#cc0000" : "#555"
		for (let i = 0; i < pips; i++) {
			ctx.beginPath()
			ctx.arc(startX + i * spacing, cy + 14, dotR, 0, Math.PI * 2)
			ctx.fill()
		}
	}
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

function drawHexOutline(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
	ctx.beginPath()
	for (let i = 0; i < 6; i++) {
		const angle = ((60 * i - 30) * Math.PI) / 180
		const px = x + size * Math.cos(angle)
		const py = y + size * Math.sin(angle)
		if (i === 0) ctx.moveTo(px, py)
		else ctx.lineTo(px, py)
	}
	ctx.closePath()
	ctx.stroke()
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
	ctx.strokeStyle = "#333"
	ctx.lineWidth = 1
	ctx.stroke()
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
	ctx.strokeStyle = color
	ctx.lineWidth = highlight ? 4 : 5
	ctx.lineCap = "round"
	ctx.beginPath()
	ctx.moveTo(pa.x + offsetX, pa.y + offsetY)
	ctx.lineTo(pb.x + offsetX, pb.y + offsetY)
	ctx.stroke()
}
