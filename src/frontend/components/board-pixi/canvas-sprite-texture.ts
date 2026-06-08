import { Sprite, Texture } from "pixi.js"

/** Applies a 2D canvas draw to a sprite, re-uploading when Pixi reuses a cached texture. */
export function setSpriteCanvasTexture(sprite: Sprite, canvas: HTMLCanvasElement): void {
	const texture = Texture.from(canvas)
	texture.source.update()
	sprite.texture = texture
}
