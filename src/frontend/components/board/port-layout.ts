import { boardPx } from "@/frontend/components/board/board-layout"
import { PORT_SCALE_MAX } from "@/shared/game/board/port-scale"

export const PORT_SIGN_RADIUS_AT_BASE = 13

export const PORT_BOUNDS_SIGN_PAD = 1.35

export const PORT_BOUNDS_SHORE_PAD_FRAC = 0.4

export const PORT_RESOURCE_ICON_MULT = 1.55

export const PORT_GENERIC_ICON_MULT = 1.05

export function portSignRadius(hexSizeScale: number): number {
	return boardPx(PORT_SIGN_RADIUS_AT_BASE) * hexSizeScale
}

export function portResourceIconSize(signR: number): number {
	return Math.round(signR * PORT_RESOURCE_ICON_MULT)
}

export function portGenericIconSize(signR: number): number {
	return Math.round(signR * PORT_GENERIC_ICON_MULT)
}

export function maxPortResourceIconLogicalPx(): number {
	return portResourceIconSize(portSignRadius(PORT_SCALE_MAX))
}

export function portBoundsSignRadius(hexSizeScale: number): number {
	return portSignRadius(hexSizeScale) * PORT_BOUNDS_SIGN_PAD
}
