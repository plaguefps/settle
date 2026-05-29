import type { BoardSnapshot } from "@/game/protocol/messages"
import type { Resource } from "@/game/types"
import { boardPx, PORT_SCREEN_HEIGHT, PORT_SCREEN_WIDTH } from "@/components/board/board-layout"
import { computePortPlacement } from "@/game/board/port-placement"
import { boardPortImageKey } from "@/lib/game-image-assets"

export function drawPortLayer(
	ctx: CanvasRenderingContext2D,
	ports: BoardSnapshot["ports"],
	positions: { x: number; y: number }[],
	offsetX: number,
	offsetY: number,
	hexSize: number,
	images: Map<string, HTMLImageElement>,
) {
	for (const port of ports) {
		const placement = computePortPlacement(port.intersectionIds, positions, hexSize)
		if (!placement) continue

		const { boatX, boatY, scale } = placement
		const bx = boatX + offsetX
		const by = boatY + offsetY

		const key = boardPortImageKey(port.type, port.resource as Resource | null)
		const img = images.get(key)
		if (!img) continue

		const w = boardPx(PORT_SCREEN_WIDTH) * scale
		const h = boardPx(PORT_SCREEN_HEIGHT) * scale

		ctx.save()
		ctx.translate(bx, by)
		ctx.drawImage(img, -w / 2, -h / 2, w, h)
		ctx.restore()
	}
}
