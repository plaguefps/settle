import type { Resource } from "@/shared/game/types"
import type { Container } from "pixi.js"
import { useApplication, useTick } from "@pixi/react"
import { Assets, Graphics, Sprite } from "pixi.js"
import { useCallback, useEffect, useRef } from "react"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	flyPosition,
	flyProgress,
	hexHighlightAlpha,
	type FlyingResource,
	type HexHighlight,
} from "@/frontend/game-animation/animation-state"
import { hexIdToBitmap } from "@/frontend/game-animation/board-projection"
import { RESOURCE_IMAGE_URL } from "@/shared/lib/game-image-assets"

const RESOURCE_TEX_SIZE = 32

function hexPolygonPoints(cx: number, cy: number, hexSize: number): number[] {
	const points: number[] = []
	for (let i = 0; i < 6; i++) {
		const angle = ((60 * i - 30) * Math.PI) / 180
		points.push(cx + hexSize * Math.cos(angle), cy + hexSize * Math.sin(angle))
	}
	return points
}

type AnimationOverlayProps = {
	overlayContainerRef: React.RefObject<Container | null>
	hexHighlights: HexHighlight[]
	flyingResources: FlyingResource[]
}

/** Imperative Pixi overlay for hex glow + flying resource sprites. */
export function AnimationOverlay({
	overlayContainerRef,
	hexHighlights,
	flyingResources,
}: AnimationOverlayProps) {
	const { app } = useApplication()
	const highlightGfxRef = useRef<Graphics | null>(null)
	const spritesRef = useRef<Map<string, Sprite>>(new Map())
	const texturesRef = useRef<Partial<Record<Resource, import("pixi.js").Texture>>>({})

	useEffect(() => {
		if (!app) return
		void (async () => {
			for (const resource of Object.keys(RESOURCE_IMAGE_URL) as Resource[]) {
				texturesRef.current[resource] = await Assets.load(RESOURCE_IMAGE_URL[resource])
			}
		})()
	}, [app])

	useEffect(() => {
		const container = overlayContainerRef.current
		if (!container || !app) return

		const sprites = spritesRef.current
		if (!highlightGfxRef.current) {
			highlightGfxRef.current = new Graphics()
			container.addChild(highlightGfxRef.current)
		}

		return () => {
			highlightGfxRef.current?.destroy()
			highlightGfxRef.current = null
			for (const sprite of sprites.values()) sprite.destroy()
			sprites.clear()
		}
	}, [app, overlayContainerRef])

	const paint = useCallback(() => {
		const container = overlayContainerRef.current
		const highlightGfx = highlightGfxRef.current
		if (!container || !highlightGfx) return

		const now = performance.now()
		highlightGfx.clear()
		for (const highlight of hexHighlights) {
			const alpha = hexHighlightAlpha(now, highlight)
			if (alpha <= 0) continue
			const { x, y } = hexIdToBitmap(highlight.hexId)
			highlightGfx.poly(hexPolygonPoints(x, y, BOARD_HEX_SIZE))
			highlightGfx.fill({ color: 0xfbbf24, alpha })
		}

		const activeIds = new Set(flyingResources.map(f => f.id))
		for (const [id, sprite] of spritesRef.current) {
			if (!activeIds.has(id)) {
				container.removeChild(sprite)
				sprite.destroy()
				spritesRef.current.delete(id)
			}
		}

		for (const fly of flyingResources) {
			let sprite = spritesRef.current.get(fly.id)
			const tex = texturesRef.current[fly.resource]
			if (!sprite && tex) {
				sprite = new Sprite(tex)
				sprite.width = RESOURCE_TEX_SIZE
				sprite.height = RESOURCE_TEX_SIZE
				sprite.anchor.set(0.5)
				container.addChild(sprite)
				spritesRef.current.set(fly.id, sprite)
			}
			if (!sprite) continue
			const t = flyProgress(now, fly)
			const pos = flyPosition(fly, t)
			sprite.position.set(pos.x, pos.y)
			sprite.alpha = t < 0.05 ? t / 0.05 : t > 0.95 ? (1 - t) / 0.05 : 1
		}
	}, [overlayContainerRef, hexHighlights, flyingResources])

	useTick(
		useCallback(() => {
			paint()
		}, [paint]),
	)

	useEffect(() => {
		paint()
	}, [paint])

	return null
}
