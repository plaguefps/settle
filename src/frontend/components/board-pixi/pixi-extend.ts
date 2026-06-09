import { extend } from "@pixi/react"
import { Container, Graphics, Sprite, Text, Texture } from "pixi.js"

let extended = false

/** Register Pixi classes used by the board renderer (call once before any board mounts). */
export function ensurePixiExtended(): void {
	if (extended) return
	extend({ Container, Graphics, Sprite, Text, Texture })
	extended = true
}
