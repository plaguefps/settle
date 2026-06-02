import type { RoomSettings } from "@/game/state/game-schemas"
import { Effect, Exit } from "effect"
import { InvalidSettingsError } from "@/errors/lobby"
import { decodeRoomSettings } from "@/game/protocol/messages"
import { DEFAULT_TURN_TIMER_SECONDS, DEFAULT_VP_TO_WIN } from "@/game/types"

/** Default lobby match settings. */
export function defaultRoomSettings(): RoomSettings {
	return {
		victoryPoints: DEFAULT_VP_TO_WIN,
		turnTimerSeconds: DEFAULT_TURN_TIMER_SECONDS,
	}
}

/** Validates and merges room settings patches. */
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
