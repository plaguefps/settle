import {
	boardPx,
	NUMBER_TOKEN_LIFT,
	NUMBER_TOKEN_STYLE,
} from "@/frontend/components/board/board-layout"
import { NUMBER_PIPS } from "@/shared/lib/game-theme"

const PIP_RADIUS = 1.5
const PIP_SPACING = 5
const STACK_DOWN = 2

/** Draws number token layer on the board canvas. */
export function drawNumberTokenLayer(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	num: number,
	discImage: HTMLImageElement | null,
) {
	const isHot = num === 6 || num === 8
	const style = NUMBER_TOKEN_STYLE[isHot ? "hot" : "normal"]
	const radius = boardPx(style.radius)
	const tokenCy = cy - boardPx(NUMBER_TOKEN_LIFT)
	const discSize = radius * 2.35

	if (discImage) {
		ctx.drawImage(discImage, cx - discSize / 2, tokenCy - discSize / 2, discSize, discSize)
	} else {
		ctx.beginPath()
		ctx.arc(cx, tokenCy, radius, 0, Math.PI * 2)
		ctx.fillStyle = "#e8d4b0"
		ctx.fill()
		ctx.strokeStyle = "#8b6914"
		ctx.lineWidth = boardPx(1.5)
		ctx.stroke()
	}

	ctx.fillStyle = isHot ? "#b91c1c" : "#1a1a1a"
	ctx.font = `bold ${boardPx(style.font)}px Georgia, serif`
	ctx.textAlign = "center"
	ctx.textBaseline = "middle"

	const pips = NUMBER_PIPS[num] ?? 0
	const stackGap = boardPx(style.stackGap)
	const stackDown = boardPx(STACK_DOWN)
	const numberY = (pips > 0 ? tokenCy - stackGap : tokenCy) + stackDown
	ctx.fillText(String(num), cx, numberY)

	if (pips > 0) {
		const dotR = boardPx(PIP_RADIUS)
		const spacing = boardPx(PIP_SPACING)
		const pipY = tokenCy + stackGap + stackDown
		const startX = cx - ((pips - 1) * spacing) / 2
		ctx.fillStyle = isHot ? "#b91c1c" : "#1a1a1a"
		for (let i = 0; i < pips; i++) {
			ctx.beginPath()
			ctx.arc(startX + i * spacing, pipY, dotR, 0, Math.PI * 2)
			ctx.fill()
		}
	}
}
