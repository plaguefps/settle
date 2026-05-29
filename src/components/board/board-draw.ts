import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import type { Resource, Terrain } from "@/game/types"
import {
	boardPx,
	BOARD_OCEAN,
	CITY_ICON_SIZE,
	DOCK_PLANK_COUNT,
	HIGHLIGHT_INTERSECTION_RADIUS,
	HIGHLIGHT_INTERSECTION_STROKE,
	NUMBER_TOKEN_LIFT,
	NUMBER_TOKEN_PIP_RADIUS,
	NUMBER_TOKEN_PIP_SPACING,
	NUMBER_TOKEN_STACK_DOWN,
	NUMBER_TOKEN_STROKE,
	NUMBER_TOKEN_STYLE,
	PULSE_RADIUS_MIN,
	PULSE_RADIUS_RANGE,
	PULSE_STROKE_WIDTH,
	ROAD_HIGHLIGHT_WIDTH,
	ROAD_STROKE_WIDTH,
	ROBBER_ICON_PX,
	ROBBER_ICON_Y_OFFSET,
	SETTLEMENT_ICON_SIZE,
} from "@/components/board/board-layout"
import { fillHex, drawImageInHexSlot } from "@/components/game/icons/hex-path"
import {
	PORT_BOAT_SCREEN_WIDTH,
	PORT_SVG_VIEW_HEIGHT,
	PORT_SVG_VIEW_WIDTH,
	portSvgKey,
} from "@/components/game/icons/port-svgs"
import { computePortPlacement } from "@/game/board/port-placement"
import {
	EDGE_INTERSECTIONS,
	hexCenter,
	HEX_COUNT,
	intersectionPositions,
} from "@/game/topology/hexes"
import { NUMBER_PIPS } from "@/lib/game-theme"

export type BoardPieceImages = {
	settlement: HTMLImageElement
	city: HTMLImageElement
}

export type BoardRenderAssets = {
	terrainImages: Map<Terrain, HTMLImageElement>
	robberImage: HTMLImageElement | null
	pieceImages: Map<string, BoardPieceImages>
	portImages: Map<string, HTMLImageElement>
}

export type BoardRenderParams = {
	hexSize: number
	offsetX: number
	offsetY: number
	board: BoardSnapshot
	gameState: GamePublicState | null
	highlightIntersections: number[]
	highlightEdges: number[]
}

export function drawBoardStatic(
	ctx: CanvasRenderingContext2D,
	width: number,
	height: number,
	params: BoardRenderParams,
	assets: BoardRenderAssets,
) {
	const { hexSize, offsetX, offsetY, board, gameState, highlightIntersections, highlightEdges } =
		params
	const positions = intersectionPositions(hexSize)

	ctx.clearRect(0, 0, width, height)
	ctx.fillStyle = BOARD_OCEAN
	ctx.fillRect(0, 0, width, height)

	for (let h = 0; h < HEX_COUNT; h++) {
		const center = hexCenter(h, hexSize)
		const cx = center.x + offsetX
		const cy = center.y + offsetY
		const terrain = (board.hexes[h]?.terrain ?? "desert") as Terrain
		const img = assets.terrainImages.get(terrain)
		if (img) {
			drawImageInHexSlot(ctx, img, cx, cy, hexSize)
		} else {
			fillHex(ctx, cx, cy, hexSize, "#888")
		}

		const num = board.hexes[h]?.number
		if (num !== null && num !== undefined) {
			drawNumberToken(ctx, cx, cy, num)
		}

		if (board.robberHexId === h && assets.robberImage) {
			const half = ROBBER_ICON_PX / 2
			ctx.drawImage(
				assets.robberImage,
				cx - half,
				cy + boardPx(ROBBER_ICON_Y_OFFSET),
				ROBBER_ICON_PX,
				ROBBER_ICON_PX,
			)
		}
	}

	for (const port of board.ports) {
		drawPort(ctx, port, positions, offsetX, offsetY, hexSize, assets.portImages)
	}

	if (gameState) {
		for (const road of gameState.roads) {
			const color = gameState.players.find(p => p.userId === road.playerId)?.color ?? "#fff"
			drawEdge(ctx, road.edgeId, offsetX, offsetY, color, positions)
		}
		for (const building of gameState.buildings) {
			const pos = positions[building.intersectionId]
			if (!pos) continue
			const color = gameState.players.find(p => p.userId === building.playerId)?.color ?? "#fff"
			const pieces = assets.pieceImages.get(color)
			if (!pieces) continue
			const px = pos.x + offsetX
			const py = pos.y + offsetY
			if (building.kind === "settlement") {
				drawCenteredIcon(ctx, pieces.settlement, px, py, SETTLEMENT_ICON_SIZE)
			} else {
				drawCenteredIcon(ctx, pieces.city, px, py, CITY_ICON_SIZE)
			}
		}
	}

	for (const id of highlightIntersections) {
		const pos = positions[id]
		if (!pos) continue
		ctx.strokeStyle = "#fde047"
		ctx.lineWidth = HIGHLIGHT_INTERSECTION_STROKE
		ctx.beginPath()
		ctx.arc(pos.x + offsetX, pos.y + offsetY, HIGHLIGHT_INTERSECTION_RADIUS, 0, Math.PI * 2)
		ctx.stroke()
	}

	for (const id of highlightEdges) {
		drawEdge(ctx, id, offsetX, offsetY, "#fde047", positions, true)
	}
}

export function drawBoardPulses(
	ctx: CanvasRenderingContext2D,
	hexSize: number,
	offsetX: number,
	offsetY: number,
	positions: { x: number; y: number }[],
	selectableHexes: number[] | undefined,
	selectableEdges: number[] | undefined,
	pulsePhase: number,
) {
	if (selectableHexes) {
		for (const hexId of selectableHexes) {
			const center = hexCenter(hexId, hexSize)
			drawTargetPulse(ctx, center.x + offsetX, center.y + offsetY, pulsePhase)
		}
	}

	if (!selectableEdges) return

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

function drawNumberToken(ctx: CanvasRenderingContext2D, cx: number, cy: number, num: number) {
	const isHot = num === 6 || num === 8
	const style = NUMBER_TOKEN_STYLE[isHot ? "hot" : "normal"]
	const radius = boardPx(style.radius)
	const tokenCy = cy - boardPx(NUMBER_TOKEN_LIFT)

	ctx.beginPath()
	ctx.arc(cx, tokenCy, radius, 0, Math.PI * 2)
	ctx.fillStyle = "#f8f8f0"
	ctx.fill()
	ctx.strokeStyle = "#ccc"
	ctx.lineWidth = boardPx(NUMBER_TOKEN_STROKE)
	ctx.stroke()

	ctx.fillStyle = isHot ? "#cc0000" : "#222"
	ctx.font = `bold ${boardPx(style.font)}px sans-serif`
	ctx.textAlign = "center"
	ctx.textBaseline = "middle"

	const pips = NUMBER_PIPS[num] ?? 0
	const stackGap = boardPx(style.stackGap)
	const stackDown = boardPx(NUMBER_TOKEN_STACK_DOWN)
	const numberY = (pips > 0 ? tokenCy - stackGap : tokenCy) + stackDown
	ctx.fillText(String(num), cx, numberY)

	if (pips > 0) {
		const dotR = boardPx(NUMBER_TOKEN_PIP_RADIUS)
		const spacing = boardPx(NUMBER_TOKEN_PIP_SPACING)
		const pipY = tokenCy + stackGap + stackDown
		const startX = cx - ((pips - 1) * spacing) / 2
		ctx.fillStyle = isHot ? "#cc0000" : "#222"
		for (let i = 0; i < pips; i++) {
			ctx.beginPath()
			ctx.arc(startX + i * spacing, pipY, dotR, 0, Math.PI * 2)
			ctx.fill()
		}
	}
}

function drawTargetPulse(ctx: CanvasRenderingContext2D, cx: number, cy: number, phase: number) {
	const t = 0.5 + 0.5 * Math.sin(phase * Math.PI * 2)
	const radius = PULSE_RADIUS_MIN + t * PULSE_RADIUS_RANGE
	const alpha = 0.35 + t * 0.55
	ctx.strokeStyle = `rgba(251, 191, 36, ${alpha})`
	ctx.lineWidth = PULSE_STROKE_WIDTH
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

	const w = boardPx(PORT_BOAT_SCREEN_WIDTH) * scale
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
	const spacing = boardPx(2.8) * scale
	const strokeW = boardPx(2.5) * scale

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
	ctx.strokeStyle = color
	ctx.lineWidth = highlight ? ROAD_HIGHLIGHT_WIDTH : ROAD_STROKE_WIDTH
	ctx.lineCap = "round"
	ctx.beginPath()
	ctx.moveTo(pa.x + offsetX, pa.y + offsetY)
	ctx.lineTo(pb.x + offsetX, pb.y + offsetY)
	ctx.stroke()
}
