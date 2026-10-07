import { describe, expect } from "bun:test"
import {
	ACTION_LOG_CATCH_UP_THRESHOLD,
	computeActionLogDelta,
} from "@/frontend/lib/action-log-delta"
import { test } from "../../alchemy-test"
import { uid } from "../../helpers/test-ids"

describe("computeActionLogDelta", () => {
	test("slices new entries and advances the index", () => {
		const log = [
			{ kind: "rolled" as const, userId: uid("u1"), dice: [2, 3] as [number, number] },
			{ kind: "built" as const, userId: uid("u1"), piece: "road" as const },
		]

		const first = computeActionLogDelta(log, 0)
		expect(first.delta.newEntries).toHaveLength(2)
		expect(first.nextIndex).toBe(2)
		expect(first.logShrunk).toBe(false)

		const second = computeActionLogDelta(log, first.nextIndex)
		expect(second.delta.newEntries).toEqual([])
		expect(second.delta.skipCatchUp).toBe(false)
		expect(second.logShrunk).toBe(false)
	})

	test("flags catch-up when too many entries arrive at once", () => {
		const log = Array.from({ length: ACTION_LOG_CATCH_UP_THRESHOLD }, (_, index) => ({
			kind: "rolled" as const,
			userId: uid(`u${index}`),
			dice: [1, 1] as [number, number],
		}))

		const { delta } = computeActionLogDelta(log, 0)
		expect(delta.skipCatchUp).toBe(true)
	})

	test("syncs the cursor without replay when the log shrinks", () => {
		const log = [{ kind: "rolled" as const, userId: uid("u1"), dice: [2, 2] as [number, number] }]
		const result = computeActionLogDelta(log, 10)

		expect(result.logShrunk).toBe(true)
		expect(result.delta.newEntries).toEqual([])
		expect(result.nextIndex).toBe(1)
	})
})
