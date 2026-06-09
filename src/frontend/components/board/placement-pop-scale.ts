/** Ease-out-back overshoots past 1; never return 0 or the pop overlay is invisible. */
export const PLACEMENT_POP_MIN_VISIBLE_SCALE = 0.12

/** Ease-out-back for placement pop (0→1). */
export function placementPopScale(elapsedMs: number, durationMs = 320): number {
	const t = Math.min(1, elapsedMs / durationMs)
	const c1 = 1.70158
	const c3 = c1 + 1
	const raw = 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
	return Math.max(PLACEMENT_POP_MIN_VISIBLE_SCALE, raw)
}
