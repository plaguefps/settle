import type { GameState } from "@/game/state/types"
import { getTurnTimerDeadline } from "@/game/turn-timer"

type TurnAlarmStorage = {
	setAlarm(scheduledTime: number | Date): Promise<void>
	deleteAlarm(): Promise<void>
}

export async function syncTurnAlarm(
	storage: TurnAlarmStorage,
	state: GameState | null,
): Promise<void> {
	const deadline = state ? getTurnTimerDeadline(state) : null
	if (deadline == null) {
		await storage.deleteAlarm()
		return
	}
	await storage.setAlarm(deadline)
}
