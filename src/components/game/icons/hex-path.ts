/** Canvas pixel size for a hex with center-to-vertex radius `hexSize`. */
export function hexDrawDimensions(hexSize: number) {
	return {
		w: hexSize * Math.sqrt(3),
		h: hexSize * 2,
	}
}

/** Draw an image centered on a hex, scaled uniformly to cover the hex slot (no stretch). */
export function drawImageInHexSlot(
	ctx: CanvasRenderingContext2D,
	img: HTMLImageElement,
	cx: number,
	cy: number,
	hexSize: number,
) {
	const { w: hexW, h: hexH } = hexDrawDimensions(hexSize)
	const scale = Math.max(hexW / img.naturalWidth, hexH / img.naturalHeight)
	const w = img.naturalWidth * scale
	const h = img.naturalHeight * scale
	ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h)
}
