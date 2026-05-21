import { useEffect, useRef } from "react"
import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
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

const TERRAIN_COLORS: Record<string, string> = {
	forest: "#228B22",
	hills: "#CD853F",
	pasture: "#90EE90",
	fields: "#FFD700",
	mountains: "#708090",
	desert: "#F4A460",
}

type BoardCanvasProps = {
	board: BoardSnapshot | null
	gameState: GamePublicState | null
	onIntersectionClick?: (id: number) => void
	onEdgeClick?: (id: number) => void
	onHexClick?: (hexId: number) => void
	highlightIntersections?: number[]
	highlightEdges?: number[]
	/** When set, clicks near any of these edges invoke onEdgeClick (not only highlighted ones). */
	selectableEdges?: number[]
	/** Hex ids that accept robber placement clicks. */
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
	const hexSize = 50

	useEffect(() => {
		const canvas = canvasRef.current
		if (!canvas || !board) return
		const ctx = canvas.getContext("2d")
		if (!ctx) return

		const positions = intersectionPositions(hexSize)
		const offsetX = canvas.width / 2
		const offsetY = canvas.height / 2

		ctx.clearRect(0, 0, canvas.width, canvas.height)
		ctx.fillStyle = "#1e3a5f"
		ctx.fillRect(0, 0, canvas.width, canvas.height)

		for (let h = 0; h < HEX_COUNT; h++) {
			const center = hexCenter(h, hexSize)
			const cx = center.x + offsetX
			const cy = center.y + offsetY
			const terrain = board.hexes[h]?.terrain ?? "desert"
			drawHex(ctx, cx, cy, hexSize - 2, TERRAIN_COLORS[terrain] ?? "#888")

			const num = board.hexes[h]?.number
			if (num !== null && num !== undefined) {
				ctx.fillStyle = num === 6 || num === 8 ? "#cc0000" : "#333"
				ctx.font = "bold 18px sans-serif"
				ctx.textAlign = "center"
				ctx.textBaseline = "middle"
				ctx.fillText(String(num), cx, cy)
			}

			if (board.robberHexId === h) {
				ctx.font = "24px sans-serif"
				ctx.fillText("🦹", cx, cy + 20)
			}
		}

		for (const port of board.ports) {
			const pos = positions[port.intersectionId]
			if (!pos) continue
			ctx.fillStyle = "#fff"
			ctx.font = "10px sans-serif"
			ctx.textAlign = "center"
			const label = port.type === "generic_3" ? "3:1" : `2:1 ${port.resource?.slice(0, 1) ?? ""}`
			ctx.fillText(label, pos.x + offsetX, pos.y + offsetY - 8)
		}

		if (gameState) {
			for (const road of gameState.roads) {
				drawEdge(ctx, road.edgeId, offsetX, offsetY, gameState.players.find((p) => p.userId === road.playerId)?.color ?? "#fff", positions)
			}
			for (const building of gameState.buildings) {
				const pos = positions[building.intersectionId]
				if (!pos) continue
				const color = gameState.players.find((p) => p.userId === building.playerId)?.color ?? "#fff"
				const px = pos.x + offsetX
				const py = pos.y + offsetY
				ctx.fillStyle = color
				if (building.kind === "settlement") {
					ctx.beginPath()
					ctx.arc(px, py, 8, 0, Math.PI * 2)
					ctx.fill()
				} else {
					ctx.fillRect(px - 8, py - 8, 16, 16)
				}
			}
		}

		for (const id of highlightIntersections) {
			const pos = positions[id]
			if (!pos) continue
			ctx.strokeStyle = "#ffff00"
			ctx.lineWidth = 2
			ctx.beginPath()
			ctx.arc(pos.x + offsetX, pos.y + offsetY, 12, 0, Math.PI * 2)
			ctx.stroke()
		}

		for (const id of highlightEdges) {
			drawEdge(ctx, id, offsetX, offsetY, "#ffff00", positions, true)
		}

		if (selectableHexes) {
			for (const hexId of selectableHexes) {
				const center = hexCenter(hexId, hexSize)
				ctx.strokeStyle = "#fbbf24"
				ctx.lineWidth = 3
				drawHex(ctx, center.x + offsetX, center.y + offsetY, hexSize - 2, "transparent")
			}
		}
	}, [board, gameState, hexSize, highlightIntersections, highlightEdges, selectableEdges, selectableHexes])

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
			selectableEdges ??
			(highlightEdges.length > 0 ? highlightEdges : null)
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
			className="w-full max-w-4xl rounded-lg border border-slate-600 cursor-crosshair"
			onClick={handleClick}
		/>
	)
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
	ctx.beginPath()
	ctx.moveTo(pa.x + offsetX, pa.y + offsetY)
	ctx.lineTo(pb.x + offsetX, pb.y + offsetY)
	ctx.stroke()
}
