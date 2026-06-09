import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { Terrain } from "@/shared/game/types"
import { Container, Graphics, Sprite } from "pixi.js"
import {
	hexPolygonPoints,
	hexTextureCoverSize,
} from "@/frontend/components/board-pixi/pixi-hex-geometry"
import { boardPx, HEX_BORDER_WIDTH } from "@/frontend/components/board/board-layout"
import { hexCenter, HEX_COUNT } from "@/shared/game/topology/hexes"

const TERRAIN_TINT: Partial<Record<Terrain, number>> = {
	forest: 0x143c1e,
	hills: 0x782814,
	pasture: 0x28641e,
	fields: 0x8c6e14,
	mountains: 0x505a64,
	desert: 0xa0823c,
}

const TERRAIN_TINT_ALPHA = 0.12

function addHexTerrain(
	parent: Container,
	cx: number,
	cy: number,
	hexSize: number,
	texture: import("pixi.js").Texture | undefined,
	fallbackColor: number,
	tintColor: number | undefined,
) {
	const container = new Container()
	container.position.set(cx, cy)

	const mask = new Graphics()
	mask.poly(hexPolygonPoints(0, 0, hexSize))
	mask.fill({ color: 0xffffff })
	container.addChild(mask)

	if (texture) {
		const frame = texture.orig
		const cover = hexTextureCoverSize(frame.width, frame.height, hexSize)
		const sprite = new Sprite(texture)
		sprite.anchor.set(0.5)
		sprite.width = cover.width
		sprite.height = cover.height
		sprite.mask = mask
		container.addChild(sprite)
	} else {
		const fill = new Graphics()
		fill.poly(hexPolygonPoints(0, 0, hexSize))
		fill.fill({ color: fallbackColor })
		container.addChild(fill)
	}

	if (tintColor !== undefined) {
		const tint = new Graphics()
		tint.poly(hexPolygonPoints(0, 0, hexSize))
		tint.fill({ color: tintColor, alpha: TERRAIN_TINT_ALPHA })
		container.addChild(tint)
	}

	parent.addChild(container)
}

export function addTerrainLayer(
	parent: Container,
	board: ReadonlyBoardSnapshot,
	hexSize: number,
	offsetX: number,
	offsetY: number,
	terrainTextures: Map<Terrain, import("pixi.js").Texture>,
) {
	for (let h = 0; h < HEX_COUNT; h++) {
		const center = hexCenter(h, hexSize)
		const cx = center.x + offsetX
		const cy = center.y + offsetY
		const terrain = (board.hexes[h]?.terrain ?? "desert") as Terrain
		const tex = terrainTextures.get(terrain)
		const tint = TERRAIN_TINT[terrain]
		addHexTerrain(parent, cx, cy, hexSize, tex, 0x888888, tint)
	}
}

export function addHexBordersLayer(
	parent: Container,
	hexSize: number,
	offsetX: number,
	offsetY: number,
) {
	const stroke = boardPx(HEX_BORDER_WIDTH)
	const outer = new Graphics()
	const inner = new Graphics()

	for (let h = 0; h < HEX_COUNT; h++) {
		const center = hexCenter(h, hexSize)
		const cx = center.x + offsetX
		const cy = center.y + offsetY
		outer.poly(hexPolygonPoints(cx, cy, hexSize))
		outer.stroke({ color: 0x000000, alpha: 0.28, width: stroke, join: "round" })
		inner.poly(hexPolygonPoints(cx, cy, hexSize * 0.98))
		inner.stroke({ color: 0xffffff, alpha: 0.08, width: stroke * 0.5, join: "round" })
	}

	parent.addChild(outer)
	parent.addChild(inner)
}
