import { extend } from "@pixi/react"
import { Container, Graphics, Sprite, Text, Texture } from "pixi.js"

let extended = false

export function ensurePixiExtended(): void {
	if (extended) return
	extend({ Container, Graphics, Sprite, Text, Texture })
	extended = true
}
