/** Pointy-top hex path for viewBox 0 0 100 86.6 (width x height ratio). */
export const HEX_PATH =
	"M50 2 L95 27 L95 59 L50 84 L5 59 L5 27 Z"

export function hexSvgWrapper(inner: string, bg: string, size = 100) {
	const h = (size * 86.6) / 100
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${h}" viewBox="0 0 100 86.6"><path d="${HEX_PATH}" fill="${bg}" stroke="#2a3a4a" stroke-width="2"/>${inner}</svg>`
}
