import type { Resource } from "@/shared/game/types"

/** Pulsing highlight on a hex after dice roll. */
export type HexHighlight = {
	hexId: number
	startedAt: number
	durationMs: number
}

/** Resource sprite flying across the board overlay. */
export type FlyingResource = {
	id: string
	resource: Resource
	fromX: number
	fromY: number
	toX: number
	toY: number
	startedAt: number
	durationMs: number
	onComplete?: () => void
}

export const ROLL_HIGHLIGHT_MS = 500
export const RESOURCE_FLY_MS = 650
export const STAGGER_MS = 120

export function flyProgress(now: number, fly: FlyingResource): number {
	return Math.min(1, (now - fly.startedAt) / fly.durationMs)
}

export function flyPosition(fly: FlyingResource, t: number): { x: number; y: number } {
	const ease = 1 - (1 - t) ** 3
	return {
		x: fly.fromX + (fly.toX - fly.fromX) * ease,
		y: fly.fromY + (fly.toY - fly.fromY) * ease - Math.sin(t * Math.PI) * 24,
	}
}

export function hexHighlightAlpha(now: number, highlight: HexHighlight): number {
	const t = (now - highlight.startedAt) / highlight.durationMs
	if (t >= 1) return 0
	return 0.35 + 0.45 * Math.sin(t * Math.PI)
}
