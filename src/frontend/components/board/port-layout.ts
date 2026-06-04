import { boardPx } from "@/frontend/components/board/board-layout"

/** Base radius for harbor trade sign (bitmap units before port `scale`). */
export const PORT_SIGN_RADIUS_AT_BASE = 13

/** Multiplier for bounds padding around port geometry. */
export const PORT_BOUNDS_SIGN_PAD = 1.35

/** Fraction of sign radius used for left/right shore padding in bounds. */
export const PORT_BOUNDS_SHORE_PAD_FRAC = 0.4

/** Port sign radius. */
export function portSignRadius(hexSizeScale: number): number {
	return boardPx(PORT_SIGN_RADIUS_AT_BASE) * hexSizeScale
}

/** Port bounds sign radius. */
export function portBoundsSignRadius(hexSizeScale: number): number {
	return portSignRadius(hexSizeScale) * PORT_BOUNDS_SIGN_PAD
}
