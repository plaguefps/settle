import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { Terrain } from "@/shared/game/types"
import { boardPx, HEX_BORDER_WIDTH } from "@/frontend/components/board/board-layout"
import {
	appendPointyTopHexPath,
	drawImageInHexSlot,
	fillHex,
} from "@/frontend/components/game/icons/hex-path"
import { hexCenter, HEX_COUNT } from "@/shared/game/topology/hexes"

const TERRAIN_TINT: Partial<Record<Terrain, string>> = {
	forest: "rgba(20,60,30,0.12)",
	hills: "rgba(120,40,20,0.1)",
	pasture: "rgba(40,100,30,0.1)",
	fields: "rgba(140,110,20,0.1)",
	mountains: "rgba(80,90,100,0.12)",
	desert: "rgba(160,130,60,0.08)",
}

/** Draws terrain layer on the board canvas. */
export function drawTerrainLayer(
	ctx: CanvasRenderingContext2D,
	board: ReadonlyBoardSnapshot,
	hexSize: number,
	offsetX: number,
	offsetY: number,
	terrainImages: Map<Terrain, HTMLImageElement>,
) {
	for (let h = 0; h < HEX_COUNT; h++) {
		const center = hexCenter(h, hexSize)
		const cx = center.x + offsetX
		const cy = center.y + offsetY
		const terrain = (board.hexes[h]?.terrain ?? "desert") as Terrain
		const img = terrainImages.get(terrain)
		if (img) {
			drawImageInHexSlot(ctx, img, cx, cy, hexSize)
		} else {
			fillHex(ctx, cx, cy, hexSize, "#888")
		}

		const tint = TERRAIN_TINT[terrain]
		if (tint) {
			ctx.save()
			appendPointyTopHexPath(ctx, cx, cy, hexSize)
			ctx.clip()
			ctx.fillStyle = tint
			ctx.fillRect(cx - hexSize * 2, cy - hexSize * 2, hexSize * 4, hexSize * 4)
			ctx.restore()
		}
	}
}

/** Draws hex borders layer on the board canvas. */
export function drawHexBordersLayer(
	ctx: CanvasRenderingContext2D,
	hexSize: number,
	offsetX: number,
	offsetY: number,
) {
	const stroke = boardPx(HEX_BORDER_WIDTH)
	ctx.strokeStyle = "rgba(0,0,0,0.28)"
	ctx.lineWidth = stroke
	ctx.lineJoin = "round"

	for (let h = 0; h < HEX_COUNT; h++) {
		const center = hexCenter(h, hexSize)
		const cx = center.x + offsetX
		const cy = center.y + offsetY
		appendPointyTopHexPath(ctx, cx, cy, hexSize)
		ctx.stroke()
	}

	ctx.strokeStyle = "rgba(255,255,255,0.08)"
	ctx.lineWidth = stroke * 0.5
	for (let h = 0; h < HEX_COUNT; h++) {
		const center = hexCenter(h, hexSize)
		appendPointyTopHexPath(ctx, center.x + offsetX, center.y + offsetY, hexSize * 0.98)
		ctx.stroke()
	}
}
