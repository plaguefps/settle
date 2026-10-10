export function hexDrawDimensions(hexSize: number) {
	return {
		w: hexSize * Math.sqrt(3),
		h: hexSize * 2,
	}
}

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

const HEX_TEXTURE_BLEED = 1.2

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
