export const PLACEMENT_POP_MIN_VISIBLE_SCALE = 0.12

export function placementPopScale(elapsedMs: number, durationMs = 320): number {
	const t = Math.min(1, elapsedMs / durationMs)
	const c1 = 1.70158
	const c3 = c1 + 1
	const raw = 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
	return Math.max(PLACEMENT_POP_MIN_VISIBLE_SCALE, raw)
}
