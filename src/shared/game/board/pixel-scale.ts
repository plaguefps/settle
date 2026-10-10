export const BASE_HEX_SIZE = 50

export function scalePx(hexSize: number, valueAtBase: number): number {
	return valueAtBase * (hexSize / BASE_HEX_SIZE)
}
