import { describe, expect } from "bun:test"
import {
	collectDeadlineSnapshots,
	collectTimerWarningFiredKeys,
	isAnyDeadlineInTimerWarningZone,
	isDeadlineInTimerWarningZone,
	pruneInactiveDeadlineKeys,
	TIMER_ENDING_WARNING_MS,
} from "@/frontend/audio/timer-ending-sound-logic"
import { test } from "../../alchemy-test"

describe("timer-ending-sound-logic", () => {
	const now = 1_000_000

	test("detects warning zone within last 5 seconds", () => {
		expect(isDeadlineInTimerWarningZone(now + TIMER_ENDING_WARNING_MS, now)).toBe(true)
		expect(isDeadlineInTimerWarningZone(now + 1, now)).toBe(true)
		expect(isDeadlineInTimerWarningZone(now + TIMER_ENDING_WARNING_MS + 1, now)).toBe(false)
		expect(isDeadlineInTimerWarningZone(now, now)).toBe(false)
	})

	test("collects turn and trade deadlines", () => {
		const snapshots = collectDeadlineSnapshots({
			turnDeadlineMs: now + 10_000,
			activeTradeOffers: [{ id: "o1", expiresAt: now + 20_000 }],
		})
		expect(snapshots).toEqual([
			{ key: `turn:${now + 10_000}`, expiresAt: now + 10_000 },
			{ key: `trade:o1:${now + 20_000}`, expiresAt: now + 20_000 },
		])
	})

	test("fires once per deadline entering warning zone", () => {
		const deadlines = collectDeadlineSnapshots({
			turnDeadlineMs: now + 3_000,
			activeTradeOffers: [],
		})
		const fired = new Set<string>()

		expect(collectTimerWarningFiredKeys(deadlines, now, fired)).toEqual([`turn:${now + 3_000}`])
		fired.add(`turn:${now + 3_000}`)
		expect(collectTimerWarningFiredKeys(deadlines, now, fired)).toEqual([])
	})

	test("prunes fired keys when deadline is extended or removed", () => {
		const oldKey = `turn:${now + 3_000}`
		const fired = new Set([oldKey])
		const extended = collectDeadlineSnapshots({
			turnDeadlineMs: now + 30_000,
			activeTradeOffers: [],
		})

		expect(pruneInactiveDeadlineKeys(extended, fired)).toEqual(new Set())
		expect(isAnyDeadlineInTimerWarningZone(extended, now)).toBe(false)
	})
})
