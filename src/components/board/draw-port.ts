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

function drawTradeMarker(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	waterAngleRad: number,
	ratio: string,
	resource: Resource | null,
	scale: number,
	resourceImages: Map<Resource, HTMLImageElement>,
) {
	const signR = boardPx(11) * scale
	const postLen = boardPx(5) * scale
	const wx = Math.cos(waterAngleRad)
	const wy = Math.sin(waterAngleRad)
	const ix = -wx
	const iy = -wy

	const signCx = x + ix * signR * 0.9
	const signCy = y + iy * signR * 0.9
	const postX = x + wx * postLen
	const postY = y + wy * postLen

	ctx.fillStyle = "rgba(20,60,90,0.35)"
	ctx.beginPath()
	ctx.ellipse(postX, postY, signR * 0.9, signR * 0.3, waterAngleRad, 0, Math.PI * 2)
	ctx.fill()

	ctx.strokeStyle = "#5c4030"
	ctx.lineWidth = boardPx(1.2) * scale
	ctx.beginPath()
	ctx.moveTo(x, y)
	ctx.lineTo(postX, postY)
	ctx.stroke()

	const grad = ctx.createRadialGradient(
		signCx - signR * 0.2,
		signCy - signR * 0.2,
		signR * 0.2,
		signCx,
		signCy,
		signR,
	)
	grad.addColorStop(0, "#fffef8")
	grad.addColorStop(1, "#e8dcc8")
	ctx.fillStyle = grad
	ctx.strokeStyle = "#5c4030"
	ctx.lineWidth = boardPx(1.4) * scale
	ctx.beginPath()
	ctx.arc(signCx, signCy, signR, 0, Math.PI * 2)
	ctx.fill()
	ctx.stroke()

	const iconSize = signR * 1.05
	if (resource) {
		const img = resourceImages.get(resource)
		if (img) {
			ctx.drawImage(
				img,
				signCx - iconSize / 2,
				signCy - iconSize * 0.72,
				iconSize,
				iconSize,
			)
		}
	} else {
		ctx.fillStyle = "#5c3020"
		ctx.font = `bold ${boardPx(9) * scale}px Georgia, serif`
		ctx.textAlign = "center"
		ctx.textBaseline = "middle"
		ctx.fillText("?", signCx, signCy - signR * 0.35)
	}

	ctx.fillStyle = "#3d2817"
	ctx.font = `bold ${boardPx(7.5) * scale}px system-ui, sans-serif`
	ctx.textAlign = "center"
	ctx.textBaseline = "middle"
	ctx.fillText(ratio, signCx, signCy + signR * 0.38)
}

export function drawPortLayer(
	ctx: CanvasRenderingContext2D,
	ports: BoardSnapshot["ports"],
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	hexSize: number,
	resourceImages: Map<Resource, HTMLImageElement>,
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
		drawTradeMarker(ctx, bx, by, waterAngleRad, ratio, resource, scale, resourceImages)
	}
}
