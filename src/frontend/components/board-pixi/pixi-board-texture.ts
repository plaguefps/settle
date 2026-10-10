import { Texture } from "pixi.js"
import { maxPortResourceIconLogicalPx } from "@/frontend/components/board/port-layout"

export function maxPortIconTexturePx(): number {
	const dpr = Math.min(globalThis.window?.devicePixelRatio ?? 1, 2.5)
	return Math.ceil(maxPortResourceIconLogicalPx() * dpr)
}

export function configureBoardTexture(texture: Texture): void {
	texture.source.autoGenerateMipmaps = false
}

export function rasterizeImageToBoardTexture(img: HTMLImageElement, pixelSize: number): Texture {
	const canvas = document.createElement("canvas")
	canvas.width = pixelSize
	canvas.height = pixelSize
	const ctx = canvas.getContext("2d")
	if (!ctx) {
		const fallback = Texture.from(img)
		configureBoardTexture(fallback)
		return fallback
	}
	ctx.imageSmoothingEnabled = true
	ctx.imageSmoothingQuality = "high"
	ctx.drawImage(img, 0, 0, pixelSize, pixelSize)
	const texture = Texture.from(canvas)
	configureBoardTexture(texture)
	return texture
}
