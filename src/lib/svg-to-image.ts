/** Load an SVG markup string as an HTMLImageElement for canvas drawing. */
export function svgStringToImage(
	svg: string,
	_width: number,
	_height: number,
): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image()
		img.onload = () => resolve(img)
		img.onerror = reject
		const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
		img.src = URL.createObjectURL(blob)
	})
}
