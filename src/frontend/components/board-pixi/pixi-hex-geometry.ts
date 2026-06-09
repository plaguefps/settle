import { hexDrawDimensions } from "@/frontend/components/game/icons/hex-path"

const HEX_TEXTURE_BLEED = 1.2

/** Closed pointy-top hex polygon for Pixi `Graphics.poly` / masks. */
export function hexPolygonPoints(cx: number, cy: number, hexSize: number): number[] {
	const points: number[] = []
	for (let i = 0; i < 6; i++) {
		const angle = ((60 * i - 30) * Math.PI) / 180
		points.push(cx + hexSize * Math.cos(angle), cy + hexSize * Math.sin(angle))
	}
	return points
}

/** Scale terrain texture to cover a hex slot (matches canvas bleed). */
export function hexTextureCoverSize(
	naturalWidth: number,
	naturalHeight: number,
	hexSize: number,
): { width: number; height: number } {
	const { w: hexW, h: hexH } = hexDrawDimensions(hexSize)
	const scale = Math.max(hexW / naturalWidth, hexH / naturalHeight) * HEX_TEXTURE_BLEED
	return { width: naturalWidth * scale, height: naturalHeight * scale }
}
