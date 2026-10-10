import type { RoomSettings } from "@/shared/game/protocol/state/settings"
import { Effect, Exit } from "effect"
import { InvalidSettingsError } from "@/shared/errors/lobby"
import { decodeRoomSettings } from "@/shared/game/protocol"
import { DEFAULT_TURN_TIMER_SECONDS, DEFAULT_VP_TO_WIN } from "@/shared/game/types"

export function defaultRoomSettings(): RoomSettings {
	return {
		victoryPoints: DEFAULT_VP_TO_WIN,
		turnTimerSeconds: DEFAULT_TURN_TIMER_SECONDS,
	}
}

export function parseRoomSettings(
	patch: Partial<RoomSettings> | RoomSettings,
	base?: RoomSettings,
) {
	return Effect.gen(function* () {
		const merged = { ...(base ?? defaultRoomSettings()), ...patch }
		const exit = decodeRoomSettings(merged)
		if (Exit.isFailure(exit)) {
			return yield* new InvalidSettingsError({ field: "settings" })
		}
		return exit.value
	})
}
