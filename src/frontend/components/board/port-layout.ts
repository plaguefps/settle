import { boardPx } from "@/frontend/components/board/board-layout"
import { PORT_SCALE_MAX } from "@/shared/game/board/port-scale"

/** Base radius for harbor trade sign (bitmap units before port `scale`). */
export const PORT_SIGN_RADIUS_AT_BASE = 13

/** Multiplier for bounds padding around port geometry. */
export const PORT_BOUNDS_SIGN_PAD = 1.35

/** Fraction of sign radius used for left/right shore padding in bounds. */
export const PORT_BOUNDS_SHORE_PAD_FRAC = 0.4

/** Resource icon diameter as a multiple of sign radius. */
export const PORT_RESOURCE_ICON_MULT = 1.55

/** Generic (3:1) icon diameter as a multiple of sign radius. */
export const PORT_GENERIC_ICON_MULT = 1.05

/** Port sign radius. */
export function portSignRadius(hexSizeScale: number): number {
	return boardPx(PORT_SIGN_RADIUS_AT_BASE) * hexSizeScale
}

/** On-board resource port icon size for a given sign radius. */
export function portResourceIconSize(signR: number): number {
	return Math.round(signR * PORT_RESOURCE_ICON_MULT)
}

/** On-board generic port icon size for a given sign radius. */
export function portGenericIconSize(signR: number): number {
	return Math.round(signR * PORT_GENERIC_ICON_MULT)
}

/** Largest resource port icon in board logical pixels (worst-case port scale). */
export function maxPortResourceIconLogicalPx(): number {
	return portResourceIconSize(portSignRadius(PORT_SCALE_MAX))
}

/** Port bounds sign radius. */
export function portBoundsSignRadius(hexSizeScale: number): number {
	return portSignRadius(hexSizeScale) * PORT_BOUNDS_SIGN_PAD
}
