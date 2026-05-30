import type { GameState } from "@/game/state/types"
import { minTradeOfferExpiry } from "@/game/rules/trade"
import { getTurnTimerDeadline } from "@/game/turn-timer"

/** Room is deleted after this long with no active WebSocket connections. */
export const ROOM_IDLE_CLEANUP_MS = 60 * 60 * 1000

/** Idle since storage key. */
export const IDLE_SINCE_STORAGE_KEY = "idleSince:v1"

type RoomAlarmStorage = {
	setAlarm(scheduledTime: number | Date): Promise<void>
	deleteAlarm(): Promise<void>
	get<T>(key: string): Promise<T | undefined>
}

/** Sync room alarms options. */
export type SyncRoomAlarmsOptions = {
	hasActiveConnections: boolean
}

/** Schedules the earliest of turn-timer, trade-offer expiry, and idle cleanup (one alarm). */
export async function syncRoomAlarms(
	storage: RoomAlarmStorage,
	state: GameState | null,
	options: SyncRoomAlarmsOptions,
): Promise<void> {
	const deadlines: number[] = []
	if (state) {
		const turnDeadline = getTurnTimerDeadline(state)
		if (turnDeadline != null) deadlines.push(turnDeadline)
		const tradeDeadline = minTradeOfferExpiry(state)
		if (tradeDeadline != null) deadlines.push(tradeDeadline)
	}
	if (!options.hasActiveConnections && state) {
		const idleSince = await storage.get<number>(IDLE_SINCE_STORAGE_KEY)
		if (idleSince != null) {
			deadlines.push(idleSince + ROOM_IDLE_CLEANUP_MS)
		}
	}
	if (deadlines.length === 0) {
		await storage.deleteAlarm()
		return
	}
	await storage.setAlarm(Math.min(...deadlines))
}
