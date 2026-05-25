import type { GameState } from "@/game/state/types"
import { minTradeOfferExpiry } from "@/game/rules/trade"
import { getTurnTimerDeadline } from "@/game/turn-timer"

type RoomAlarmStorage = {
	setAlarm(scheduledTime: number | Date): Promise<void>
	deleteAlarm(): Promise<void>
}

/** Schedules the earliest of turn-timer and trade-offer expiry (DO allows one alarm). */
export async function syncRoomAlarms(
	storage: RoomAlarmStorage,
	state: GameState | null,
): Promise<void> {
	const deadlines: number[] = []
	if (state) {
		const turnDeadline = getTurnTimerDeadline(state)
		if (turnDeadline != null) deadlines.push(turnDeadline)
		const tradeDeadline = minTradeOfferExpiry(state)
		if (tradeDeadline != null) deadlines.push(tradeDeadline)
	}
	if (deadlines.length === 0) {
		await storage.deleteAlarm()
		return
	}
	await storage.setAlarm(Math.min(...deadlines))
}
