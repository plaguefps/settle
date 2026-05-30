import { describe, expect, it, mock } from "bun:test"
import {
	IDLE_SINCE_STORAGE_KEY,
	ROOM_IDLE_CLEANUP_MS,
	syncRoomAlarms,
} from "@/durable-objects/sync-turn-alarm"
import { createInitialGameStateForTest } from "@/game/state/types"

function mockStorage(overrides: { idleSince?: number }) {
	const store = new Map<string, unknown>()
	if (overrides.idleSince != null) {
		store.set(IDLE_SINCE_STORAGE_KEY, overrides.idleSince)
	}
	return {
		setAlarm: mock(),
		deleteAlarm: mock(),
		get: async <T>(key: string) => store.get(key) as T | undefined,
	}
}

describe("syncRoomAlarms", () => {
	it("schedules idle cleanup when there are no connections", async () => {
		const idleSince = 5_000_000
		const storage = mockStorage({ idleSince })
		const state = createInitialGameStateForTest("r1", "Room", "p1", "Host", {
			victoryPoints: 10,
			turnTimerSeconds: 60,
		})

		await syncRoomAlarms(storage, state, { hasActiveConnections: false })

		expect(storage.setAlarm).toHaveBeenCalledWith(idleSince + ROOM_IDLE_CLEANUP_MS)
	})

	it("does not schedule idle cleanup while connections are active", async () => {
		const idleSince = 5_000_000
		const storage = mockStorage({ idleSince })
		const state = createInitialGameStateForTest("r1", "Room", "p1", "Host", {
			victoryPoints: 10,
			turnTimerSeconds: 60,
		})

		await syncRoomAlarms(storage, state, { hasActiveConnections: true })

		expect(storage.setAlarm).not.toHaveBeenCalled()
		expect(storage.deleteAlarm).toHaveBeenCalled()
	})

	it("picks the earliest deadline between game timers and idle cleanup", async () => {
		const now = 10_000_000
		const idleSince = now
		const storage = mockStorage({ idleSince })
		const state = {
			...createInitialGameStateForTest("r1", "Room", "p1", "Host", {
				victoryPoints: 10,
				turnTimerSeconds: 90,
			}),
			phase: "playing" as const,
			turnRollDeadlineMs: now + 30_000,
		}

		await syncRoomAlarms(storage, state, { hasActiveConnections: false })

		expect(storage.setAlarm).toHaveBeenCalledWith(now + 30_000)
	})
})
