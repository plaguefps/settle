import type { Terrain } from "@/game/types"
import { HEX_STROKE_ATTRS, SVG_DEFS } from "./svg-defs"
import { terrainGradientStyle, terrainInnerMarkup } from "./terrain-art"

/** Pointy-top hex path; viewBox is tight to the shape (no side padding). */
export const HEX_VIEW_X = 12.5
export const HEX_VIEW_Y = 0
export const HEX_VIEW_WIDTH = 75
export const HEX_VIEW_HEIGHT = 86.6
export const HEX_VIEW_BOX = `${HEX_VIEW_X} ${HEX_VIEW_Y} ${HEX_VIEW_WIDTH} ${HEX_VIEW_HEIGHT}`
/** Width ÷ height for a pointy-top hex (= √3 / 2). */
export const HEX_WIDTH_RATIO = HEX_VIEW_WIDTH / HEX_VIEW_HEIGHT

export const HEX_PATH = "M50 0 L87.5 21.65 L87.5 64.95 L50 86.6 L12.5 64.95 L12.5 21.65 Z"

/** Canvas pixel size for a hex with center-to-vertex radius `hexSize`. */
export function hexDrawDimensions(hexSize: number) {
	return {
		w: hexSize * Math.sqrt(3),
		h: hexSize * 2,
	}
}

export function hexSvgWrapper(inner: string, terrain: Terrain, height = 100) {
	const width = height * HEX_WIDTH_RATIO
	const gradientStyle = terrainGradientStyle(terrain)
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${HEX_VIEW_BOX}">
${gradientStyle}
${SVG_DEFS}
<path d="${HEX_PATH}" fill="url(#hexBaseGrad)" ${HEX_STROKE_ATTRS}/>
<g clip-path="url(#hexClip)">${inner}</g>
</svg>`
}

/** Build full hex SVG from terrain type (shared art for canvas + React). */
export function hexSvgForTerrain(terrain: Terrain, height = 100): string {
	return hexSvgWrapper(terrainInnerMarkup(terrain), terrain, height)
}

/** React children for terrain illustration (no wrapper path). */
export function terrainArtReactInner(terrain: Terrain): string {
	return terrainInnerMarkup(terrain)
}
