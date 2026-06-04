import { describe, expect, it, mock } from "bun:test"
import { minTradeOfferExpiry } from "@/shared/game/trading/trade"

/** Keep in sync with {@link GameRoomDO} (`game-room.ts`). */
const ROOM_IDLE_CLEANUP_MS = 60 * 60 * 1000
const IDLE_SINCE_STORAGE_KEY = "idleSince:v1"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { getTurnTimerDeadline } from "@/shared/game/turn-timer"

/** Mirrors {@link GameRoomDO} alarm scheduling (see `syncRoomAlarms` in game-room.ts). */
async function scheduleRoomAlarms(
	storage: {
		setAlarm: ReturnType<typeof mock>
		deleteAlarm: ReturnType<typeof mock>
		get: (key: string) => Promise<unknown>
	},
	state: ReturnType<typeof createInitialGameStateForTest> | null,
	hasActiveConnections: boolean,
): Promise<void> {
	const deadlines: number[] = []
	if (state) {
		const turnDeadline = getTurnTimerDeadline(state)
		if (turnDeadline != null) deadlines.push(turnDeadline)
		const tradeDeadline = minTradeOfferExpiry(state)
		if (tradeDeadline != null) deadlines.push(tradeDeadline)
	}
	if (!hasActiveConnections && state) {
		const idleSince = await storage.get(IDLE_SINCE_STORAGE_KEY)
		if (typeof idleSince === "number") {
			deadlines.push(idleSince + ROOM_IDLE_CLEANUP_MS)
		}
	}
	if (deadlines.length === 0) {
		void storage.deleteAlarm()
		return
	}
	void storage.setAlarm(Math.min(...deadlines))
}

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

describe("GameRoomDO alarm scheduling", () => {
	it("schedules idle cleanup when there are no connections", async () => {
		const idleSince = 5_000_000
		const storage = mockStorage({ idleSince })
		const state = createInitialGameStateForTest("r1", "Room", "p1", "Host", {
			victoryPoints: 10,
			turnTimerSeconds: 60,
		})

		await scheduleRoomAlarms(storage, state, false)

		expect(storage.setAlarm).toHaveBeenCalledWith(idleSince + ROOM_IDLE_CLEANUP_MS)
	})

	it("does not schedule idle cleanup while connections are active", async () => {
		const idleSince = 5_000_000
		const storage = mockStorage({ idleSince })
		const state = createInitialGameStateForTest("r1", "Room", "p1", "Host", {
			victoryPoints: 10,
			turnTimerSeconds: 60,
		})

		await scheduleRoomAlarms(storage, state, true)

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

		await scheduleRoomAlarms(storage, state, false)

		expect(storage.setAlarm).toHaveBeenCalledWith(now + 30_000)
	})
})
