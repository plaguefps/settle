/** Hex radius used when board layout constants were first tuned (px). */
export const BASE_HEX_SIZE = 50

/** Scale a pixel value from {@link BASE_HEX_SIZE} to another hex radius. */
export function scalePx(hexSize: number, valueAtBase: number): number {
	return valueAtBase * (hexSize / BASE_HEX_SIZE)
}
