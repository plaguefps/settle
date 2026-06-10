import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { Resource } from "@/shared/game/types"
import { Container, Graphics, Sprite, Text } from "pixi.js"
import { boardPx } from "@/frontend/components/board/board-layout"
import {
	portGenericIconSize,
	portResourceIconSize,
	portSignRadius,
} from "@/frontend/components/board/port-layout"
import { APP_FONT_FAMILY } from "@/frontend/lib/app-font-family"
import { computePortPlacement } from "@/shared/game/board/port-placement"

function addHarborQuay(
	parent: Container,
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

	const quay = new Graphics()
	quay.poly([lSx, lSy, rSx, rSy, rWx, rWy, lWx, lWy])
	quay.fill({ color: 0x7a6030 })
	quay.stroke({ color: 0x4a3018, width: boardPx(0.9) * scale })
	parent.addChild(quay)
}

function addHarborWake(
	parent: Container,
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

	const wake = new Graphics()
	for (const side of [-1, 1]) {
		const sx = x + px * side * boardPx(3) * scale
		const sy = y + py * side * boardPx(3) * scale
		const cpx = x + wx * reach * 0.45 + px * side * boardPx(6) * scale
		const cpy = y + wy * reach * 0.45 + py * side * boardPx(6) * scale
		const ex = x + wx * reach
		const ey = y + wy * reach
		wake.moveTo(sx, sy)
		wake.quadraticCurveTo(cpx, cpy, ex, ey)
		wake.stroke({ color: 0xb4dcff, alpha: 0.35, width: boardPx(1) * scale, cap: "round" })
	}
	parent.addChild(wake)
}

function addTradeMarker(
	parent: Container,
	x: number,
	y: number,
	waterAngleRad: number,
	ratio: string,
	resource: Resource | null,
	scale: number,
	resourceTextures: Map<Resource, import("pixi.js").Texture>,
) {
	const signR = portSignRadius(scale)
	const wx = Math.cos(waterAngleRad)
	const wy = Math.sin(waterAngleRad)
	const ix = -wx
	const iy = -wy
	const signCx = x + ix * signR * 0.85
	const signCy = y + iy * signR * 0.85

	addHarborWake(parent, x, y, waterAngleRad, scale)

	const shadow = new Graphics()
	shadow.ellipse(x + wx * signR * 0.35, y + wy * signR * 0.35, signR * 0.95, signR * 0.28)
	shadow.fill({ color: 0x143c5a, alpha: 0.3 })
	parent.addChild(shadow)

	const sign = new Graphics()
	sign.circle(signCx, signCy, signR)
	sign.fill({ color: 0xfffef8 })
	sign.stroke({ color: 0x5c4030, width: boardPx(1.5) * scale })
	parent.addChild(sign)

	const iconSize = resource ? portResourceIconSize(signR) : portGenericIconSize(signR)
	if (resource) {
		const tex = resourceTextures.get(resource)
		if (tex) {
			const iconY = Math.round(signCy - signR * 0.42)
			const sprite = new Sprite(tex)
			sprite.anchor.set(0.5)
			sprite.roundPixels = true
			sprite.scale.set(iconSize / tex.width)
			sprite.position.set(Math.round(signCx), iconY)
			parent.addChild(sprite)
		}
	} else {
		const question = new Text({
			text: "?",
			style: {
				fontFamily: APP_FONT_FAMILY,
				fontSize: boardPx(10) * scale,
				fontWeight: "bold",
				fill: 0x5c3020,
			},
		})
		question.anchor.set(0.5)
		question.position.set(signCx, signCy - signR * 0.38)
		parent.addChild(question)
	}

	const ratioText = new Text({
		text: ratio,
		style: {
			fontFamily: APP_FONT_FAMILY,
			fontSize: boardPx(8) * scale,
			fontWeight: "bold",
			fill: 0x3d2817,
		},
	})
	ratioText.anchor.set(0.5)
	ratioText.position.set(signCx, signCy + signR * 0.42)
	parent.addChild(ratioText)
}

export function addPortLayer(
	parent: Container,
	ports: ReadonlyBoardSnapshot["ports"],
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	hexSize: number,
	resourceTextures: Map<Resource, import("pixi.js").Texture>,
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

		addHarborQuay(parent, lx, ly, rx, ry, waterAngleRad, scale)
		addTradeMarker(
			parent,
			bx,
			by,
			waterAngleRad,
			port.type === "generic_3" ? "3:1" : "2:1",
			port.type === "special_2" ? (port.resource as Resource) : null,
			scale,
			resourceTextures,
		)
	}
}
