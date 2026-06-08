/** Pointy-top hex: center-to-vertex radius. */
export function hexDrawDimensions(hexSize: number) {
	return {
		w: hexSize * Math.sqrt(3),
		h: hexSize * 2,
	}
}

/** SVG path `d` for a pointy-top hex (same geometry as {@link appendPointyTopHexPath}). */
export function pointyTopHexPathD(cx: number, cy: number, hexSize: number): string {
	let d = ""
	for (let i = 0; i < 6; i++) {
		const angle = ((60 * i - 30) * Math.PI) / 180
		const px = cx + hexSize * Math.cos(angle)
		const py = cy + hexSize * Math.sin(angle)
		d += `${i === 0 ? "M" : "L"} ${px.toFixed(2)} ${py.toFixed(2)} `
	}
	return `${d}Z`
}

/** Overscale terrain art inside the clip so asset margins do not leave ocean gaps. */
const HEX_TEXTURE_BLEED = 1.2

/** Append a closed pointy-top hex (vertex at top); does not stroke or fill. */
export function appendPointyTopHexPath(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	hexSize: number,
) {
	ctx.beginPath()
	for (let i = 0; i < 6; i++) {
		const angle = ((60 * i - 30) * Math.PI) / 180
		const px = cx + hexSize * Math.cos(angle)
		const py = cy + hexSize * Math.sin(angle)
		if (i === 0) ctx.moveTo(px, py)
		else ctx.lineTo(px, py)
	}
	ctx.closePath()
}

/** Draw an image clipped to the hex, scaled to cover with bleed past the edges. */
export function drawImageInHexSlot(
	ctx: CanvasRenderingContext2D,
	img: HTMLImageElement,
	cx: number,
	cy: number,
	hexSize: number,
) {
	const { w: hexW, h: hexH } = hexDrawDimensions(hexSize)
	const scale = Math.max(hexW / img.naturalWidth, hexH / img.naturalHeight) * HEX_TEXTURE_BLEED
	const w = img.naturalWidth * scale
	const h = img.naturalHeight * scale

	ctx.save()
	appendPointyTopHexPath(ctx, cx, cy, hexSize)
	ctx.clip()
	ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h)
	ctx.restore()
}

/** Solid fill for a pointy-top hex (e.g. terrain placeholder). */
export function fillHex(
	ctx: CanvasRenderingContext2D,
	cx: number,
	cy: number,
	hexSize: number,
	color: string,
) {
	appendPointyTopHexPath(ctx, cx, cy, hexSize)
	ctx.fillStyle = color
	ctx.fill()
}
