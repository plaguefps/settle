import type { BoardSnapshot } from "@/game/protocol/messages"
import type { Resource } from "@/game/types"
import { boardPx } from "@/components/board/board-layout"
import { computePortPlacement } from "@/game/board/port-placement"

const PIER_PLANKS = 3

function drawPierPlanks(
	ctx: CanvasRenderingContext2D,
	shoreX: number,
	shoreY: number,
	waterX: number,
	waterY: number,
	scale: number,
) {
	const dx = waterX - shoreX
	const dy = waterY - shoreY
	const len = Math.hypot(dx, dy) || 1
	const ux = dx / len
	const uy = dy / len
	const px = -uy
	const py = ux
	const plankLen = len * 0.88
	const spacing = boardPx(2.2) * scale
	const strokeW = boardPx(1.8) * scale

	ctx.strokeStyle = "#6b4f10"
	ctx.lineCap = "round"

	for (let i = 0; i < PIER_PLANKS; i++) {
		const t = (i - (PIER_PLANKS - 1) / 2) * spacing
		const sx = shoreX + px * t
		const sy = shoreY + py * t
		ctx.lineWidth = strokeW
		ctx.beginPath()
		ctx.moveTo(sx, sy)
		ctx.lineTo(sx + ux * plankLen, sy + uy * plankLen)
		ctx.stroke()
	}
}

function drawResourceGlyph(ctx: CanvasRenderingContext2D, resource: Resource, r: number) {
	ctx.save()
	switch (resource) {
		case "lumber":
			ctx.fillStyle = "#2d5a27"
			ctx.beginPath()
			ctx.moveTo(0, -r * 0.9)
			ctx.lineTo(-r * 0.55, r * 0.7)
			ctx.lineTo(0, r * 0.35)
			ctx.lineTo(r * 0.55, r * 0.7)
			ctx.closePath()
			ctx.fill()
			break
		case "brick":
			ctx.fillStyle = "#b84a32"
			for (const [brickX, brickY] of [
				[-r * 0.55, -r * 0.2],
				[r * 0.1, -r * 0.2],
				[-r * 0.2, r * 0.35],
			] as const) {
				ctx.fillRect(brickX - r * 0.35, brickY - r * 0.18, r * 0.7, r * 0.36)
			}
			break
		case "wool":
			ctx.fillStyle = "#7cb342"
			ctx.beginPath()
			ctx.ellipse(0, 0, r * 0.75, r * 0.5, 0, 0, Math.PI * 2)
			ctx.fill()
			break
		case "grain":
			ctx.fillStyle = "#d4a017"
			for (const ox of [-r * 0.35, 0, r * 0.35]) {
				ctx.beginPath()
				ctx.moveTo(ox, -r * 0.75)
				ctx.lineTo(ox + r * 0.2, r * 0.65)
				ctx.lineTo(ox - r * 0.2, r * 0.65)
				ctx.closePath()
				ctx.fill()
			}
			break
		case "ore":
			ctx.fillStyle = "#6b7280"
			ctx.beginPath()
			ctx.moveTo(-r * 0.65, r * 0.55)
			ctx.lineTo(0, -r * 0.75)
			ctx.lineTo(r * 0.65, r * 0.55)
			ctx.closePath()
			ctx.fill()
			break
	}
	ctx.restore()
}

function drawTradeMarker(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	waterAngleRad: number,
	ratio: string,
	resource: Resource | null,
	scale: number,
) {
	const signR = boardPx(11) * scale
	const postH = boardPx(6) * scale

	ctx.save()
	ctx.translate(x, y)
	// Sign faces the island; water lies along +X in local space after rotation.
	ctx.rotate(waterAngleRad + Math.PI)

	ctx.fillStyle = "rgba(20,60,90,0.35)"
	ctx.beginPath()
	ctx.ellipse(0, postH * 0.35, signR * 1.1, signR * 0.35, 0, 0, Math.PI * 2)
	ctx.fill()

	ctx.strokeStyle = "#5c4030"
	ctx.lineWidth = boardPx(1.2) * scale
	ctx.beginPath()
	ctx.moveTo(0, postH * 0.2)
	ctx.lineTo(0, -postH)
	ctx.stroke()

	const grad = ctx.createLinearGradient(0, -signR * 1.4, 0, -signR * 0.2)
	grad.addColorStop(0, "#fffef8")
	grad.addColorStop(1, "#e8dcc8")
	ctx.fillStyle = grad
	ctx.strokeStyle = "#5c4030"
	ctx.lineWidth = boardPx(1.4) * scale
	ctx.beginPath()
	ctx.arc(0, -signR * 0.85, signR, 0, Math.PI * 2)
	ctx.fill()
	ctx.stroke()

	if (resource) {
		drawResourceGlyph(ctx, resource, signR * 0.42)
	} else {
		ctx.fillStyle = "#5c3020"
		ctx.font = `bold ${boardPx(9) * scale}px Georgia, serif`
		ctx.textAlign = "center"
		ctx.textBaseline = "middle"
		ctx.fillText("?", 0, -signR * 1.05)
	}

	ctx.fillStyle = "#3d2817"
	ctx.font = `bold ${boardPx(7.5) * scale}px system-ui, sans-serif`
	ctx.textAlign = "center"
	ctx.textBaseline = "middle"
	ctx.fillText(ratio, 0, -signR * 0.55)

	ctx.restore()
}

export function drawPortLayer(
	ctx: CanvasRenderingContext2D,
	ports: BoardSnapshot["ports"],
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	hexSize: number,
) {
	for (const port of ports) {
		const placement = computePortPlacement(port.intersectionIds, positions, hexSize)
		if (!placement) continue

		const { leftX, leftY, rightX, rightY, boatX, boatY, scale, waterAngleRad } = placement
		const bx = boatX + offsetX
		const by = boatY + offsetY

		drawPierPlanks(ctx, leftX + offsetX, leftY + offsetY, bx, by, scale)
		drawPierPlanks(ctx, rightX + offsetX, rightY + offsetY, bx, by, scale)

		const ratio = port.type === "generic_3" ? "3:1" : "2:1"
		const resource = port.type === "special_2" ? (port.resource as Resource) : null
		drawTradeMarker(ctx, bx, by, waterAngleRad, ratio, resource, scale)
	}
}
