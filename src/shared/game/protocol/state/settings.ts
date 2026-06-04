import * as S from "effect/Schema"
import {
	DEFAULT_TURN_TIMER_SECONDS,
	DEFAULT_VP_TO_WIN,
	MAX_TURN_TIMER_SECONDS,
	MAX_VP_TO_WIN,
	MIN_TURN_TIMER_SECONDS,
	MIN_VP_TO_WIN,
} from "@/shared/game/types"

/** Host-configurable match options validated at room creation. */
export const RoomSettingsSchema = S.Struct({
	victoryPoints: S.Int.check(
		S.isGreaterThanOrEqualTo(MIN_VP_TO_WIN),
		S.isLessThanOrEqualTo(MAX_VP_TO_WIN),
	).annotate({ default: DEFAULT_VP_TO_WIN }),
	turnTimerSeconds: S.Int.check(
		S.isGreaterThanOrEqualTo(MIN_TURN_TIMER_SECONDS),
		S.isLessThanOrEqualTo(MAX_TURN_TIMER_SECONDS),
	).annotate({ default: DEFAULT_TURN_TIMER_SECONDS }),
})
export type RoomSettings = typeof RoomSettingsSchema.Type

/** Host settings patch (all fields optional). */
export const PartialRoomSettingsSchema = S.Struct({
	victoryPoints: S.optionalKey(
		S.Int.check(S.isGreaterThanOrEqualTo(MIN_VP_TO_WIN), S.isLessThanOrEqualTo(MAX_VP_TO_WIN)),
	),
	turnTimerSeconds: S.optionalKey(
		S.Int.check(
			S.isGreaterThanOrEqualTo(MIN_TURN_TIMER_SECONDS),
			S.isLessThanOrEqualTo(MAX_TURN_TIMER_SECONDS),
		),
	),
})
