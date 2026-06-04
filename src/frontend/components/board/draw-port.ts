import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { Resource } from "@/shared/game/types"
import { boardPx } from "@/frontend/components/board/board-layout"
import { portSignRadius } from "@/frontend/components/board/port-layout"
import { computePortPlacement } from "@/shared/game/board/port-placement"

/** Compact wooden quay between shore vertices (replaces pier planks). */
function drawHarborQuay(
	ctx: CanvasRenderingContext2D,
	leftX: number,
	leftY: number,
	rightX: number,
	rightY: number,
	waterAngleRad: number,
	scale: number,
) {
	const wx = Math.cos(waterAngleRad)
	const wy = Math.sin(waterAngleRad)
	const span = Math.hypot(rightX - leftX, rightY - leftY) || 1
	const tx = (rightX - leftX) / span
	const ty = (rightY - leftY) / span
	const shorePad = boardPx(3) * scale
	const reach = boardPx(10) * scale

	const lSx = leftX - tx * shorePad
	const lSy = leftY - ty * shorePad
	const rSx = rightX + tx * shorePad
	const rSy = rightY + ty * shorePad
	const lWx = lSx + wx * reach
	const lWy = lSy + wy * reach
	const rWx = rSx + wx * reach
	const rWy = rSy + wy * reach

	const grad = ctx.createLinearGradient(lSx, lSy, lWx, lWy)
	grad.addColorStop(0, "#9a7848")
	grad.addColorStop(1, "#6b4f10")

	ctx.fillStyle = grad
	ctx.beginPath()
	ctx.moveTo(lSx, lSy)
	ctx.lineTo(rSx, rSy)
	ctx.lineTo(rWx, rWy)
	ctx.lineTo(lWx, lWy)
	ctx.closePath()
	ctx.fill()
	ctx.strokeStyle = "#4a3018"
	ctx.lineWidth = boardPx(0.9) * scale
	ctx.stroke()
}

/** Soft wake lines in the water behind the trade buoy. */
function drawHarborWake(
	ctx: CanvasRenderingContext2D,
	x: number,
	y: number,
	waterAngleRad: number,
	scale: number,
) {
	const wx = Math.cos(waterAngleRad)
	const wy = Math.sin(waterAngleRad)
	const px = -wy
	const py = wx
	const reach = boardPx(14) * scale

	ctx.strokeStyle = "rgba(180,220,255,0.35)"
	ctx.lineWidth = boardPx(1) * scale
	ctx.lineCap = "round"

	for (const side of [-1, 1]) {
		ctx.beginPath()
		ctx.moveTo(x + px * side * boardPx(3) * scale, y + py * side * boardPx(3) * scale)
		ctx.quadraticCurveTo(
			x + wx * reach * 0.45 + px * side * boardPx(6) * scale,
			y + wy * reach * 0.45 + py * side * boardPx(6) * scale,
			x + wx * reach,
			y + wy * reach,
		)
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
	const signR = portSignRadius(scale)
	const wx = Math.cos(waterAngleRad)
	const wy = Math.sin(waterAngleRad)
	const ix = -wx
	const iy = -wy

	const signCx = x + ix * signR * 0.85
	const signCy = y + iy * signR * 0.85

	drawHarborWake(ctx, x, y, waterAngleRad, scale)

	ctx.fillStyle = "rgba(20,60,90,0.3)"
	ctx.beginPath()
	ctx.ellipse(
		x + wx * signR * 0.35,
		y + wy * signR * 0.35,
		signR * 0.95,
		signR * 0.28,
		waterAngleRad,
		0,
		Math.PI * 2,
	)
	ctx.fill()

	const grad = ctx.createRadialGradient(
		signCx - signR * 0.15,
		signCy - signR * 0.15,
		signR * 0.15,
		signCx,
		signCy,
		signR,
	)
	grad.addColorStop(0, "#fffef8")
	grad.addColorStop(1, "#e8dcc8")
	ctx.fillStyle = grad
	ctx.strokeStyle = "#5c4030"
	ctx.lineWidth = boardPx(1.5) * scale
	ctx.beginPath()
	ctx.arc(signCx, signCy, signR, 0, Math.PI * 2)
	ctx.fill()
	ctx.stroke()

	const iconSize = signR * (resource ? 1.55 : 1.05)
	if (resource) {
		const img = resourceImages.get(resource)
		if (img) {
			const iconY = signCy - signR * 0.42
			ctx.drawImage(img, signCx - iconSize / 2, iconY - iconSize / 2, iconSize, iconSize)
		}
	} else {
		ctx.fillStyle = "#5c3020"
		ctx.font = `bold ${boardPx(10) * scale}px Georgia, serif`
		ctx.textAlign = "center"
		ctx.textBaseline = "middle"
		ctx.fillText("?", signCx, signCy - signR * 0.38)
	}

	ctx.fillStyle = "#3d2817"
	ctx.font = `bold ${boardPx(8) * scale}px system-ui, sans-serif`
	ctx.textAlign = "center"
	ctx.textBaseline = "middle"
	ctx.fillText(ratio, signCx, signCy + signR * 0.42)
}

/** Draws port layer on the board canvas. */
export function drawPortLayer(
	ctx: CanvasRenderingContext2D,
	ports: ReadonlyBoardSnapshot["ports"],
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
		const lx = leftX + offsetX
		const ly = leftY + offsetY
		const rx = rightX + offsetX
		const ry = rightY + offsetY
		const bx = boatX + offsetX
		const by = boatY + offsetY

		drawHarborQuay(ctx, lx, ly, rx, ry, waterAngleRad, scale)
		drawTradeMarker(
			ctx,
			bx,
			by,
			waterAngleRad,
			port.type === "generic_3" ? "3:1" : "2:1",
			port.type === "special_2" ? (port.resource as Resource) : null,
			scale,
			resourceImages,
		)
	}
}
