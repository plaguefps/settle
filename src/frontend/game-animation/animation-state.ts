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
	startDelayMs?: number
	durationMs: number
	onComplete?: () => void
}

export const ROLL_HIGHLIGHT_MS = 500
export const RESOURCE_FLY_MS = 1000
export const STAGGER_MS = 120
/** Stagger between resources in a single production batch (e.g. city → 2 ore). */
export const PRODUCTION_STAGGER_MS = 200

export function flyProgress(now: number, fly: FlyingResource): number {
	const elapsed = now - fly.startedAt - (fly.startDelayMs ?? 0)
	if (elapsed <= 0) return 0
	return Math.min(1, elapsed / fly.durationMs)
}

export function flyTotalDurationMs(fly: FlyingResource): number {
	return (fly.startDelayMs ?? 0) + fly.durationMs
}

/** Small ring offset so multiple sprites spawned on one hex do not fully overlap. */
export function productionSpawnOffset(index: number, total: number): { x: number; y: number } {
	if (total <= 1) return { x: 0, y: 0 }
	const angle = (index / total) * Math.PI * 2 - Math.PI / 2
	const radius = 14
	return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }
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
