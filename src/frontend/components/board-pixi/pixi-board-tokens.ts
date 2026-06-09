import { Container, Graphics, Sprite, Text } from "pixi.js"
import {
	boardPx,
	NUMBER_TOKEN_LIFT,
	NUMBER_TOKEN_STYLE,
} from "@/frontend/components/board/board-layout"
import { APP_FONT_FAMILY } from "@/frontend/lib/app-font-family"
import { NUMBER_PIPS } from "@/shared/lib/game-theme"

const PIP_RADIUS = 1.5
const PIP_SPACING = 5
const STACK_DOWN = 2

export function addNumberToken(
	parent: Container,
	cx: number,
	cy: number,
	num: number,
	discTexture: import("pixi.js").Texture | null,
) {
	const isHot = num === 6 || num === 8
	const style = NUMBER_TOKEN_STYLE[isHot ? "hot" : "normal"]
	const radius = boardPx(style.radius)
	const tokenCy = cy - boardPx(NUMBER_TOKEN_LIFT)
	const discSize = radius * 2.35

	const container = new Container()

	if (discTexture) {
		const disc = new Sprite(discTexture)
		disc.anchor.set(0.5)
		disc.position.set(cx, tokenCy)
		disc.width = discSize
		disc.height = discSize
		container.addChild(disc)
	} else {
		const fallback = new Graphics()
		fallback.circle(cx, tokenCy, radius)
		fallback.fill({ color: 0xe8d4b0 })
		fallback.stroke({ color: 0x8b6914, width: boardPx(1.5) })
		container.addChild(fallback)
	}

	const pips = NUMBER_PIPS[num] ?? 0
	const stackGap = boardPx(style.stackGap)
	const stackDown = boardPx(STACK_DOWN)
	const numberY = (pips > 0 ? tokenCy - stackGap : tokenCy) + stackDown

	const numberText = new Text({
		text: String(num),
		style: {
			fontFamily: APP_FONT_FAMILY,
			fontSize: boardPx(style.font),
			fontWeight: "bold",
			fill: isHot ? 0xb91c1c : 0x1a1a1a,
			align: "center",
		},
	})
	numberText.anchor.set(0.5)
	numberText.position.set(cx, numberY)
	container.addChild(numberText)

	if (pips > 0) {
		const dotR = boardPx(PIP_RADIUS)
		const spacing = boardPx(PIP_SPACING)
		const pipY = tokenCy + stackGap + stackDown
		const startX = cx - ((pips - 1) * spacing) / 2
		const pipGfx = new Graphics()
		for (let i = 0; i < pips; i++) {
			pipGfx.circle(startX + i * spacing, pipY, dotR)
			pipGfx.fill({ color: isHot ? 0xb91c1c : 0x1a1a1a })
		}
		container.addChild(pipGfx)
	}

	parent.addChild(container)
}
