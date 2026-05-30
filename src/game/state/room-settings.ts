import { Result } from "better-result"
import { InvalidSettingsError } from "@/errors/lobby"
import { roomSettingsSchema, type RoomSettings } from "../protocol/messages"
import {
	DEFAULT_TURN_TIMER_SECONDS,
	DEFAULT_VP_TO_WIN,
	MAX_TURN_TIMER_SECONDS,
	MAX_VP_TO_WIN,
	MIN_TURN_TIMER_SECONDS,
	MIN_VP_TO_WIN,
} from "../types"

function clampInt(value: number, min: number, max: number, fallback: number): number {
	if (!Number.isFinite(value)) return fallback
	return Math.min(max, Math.max(min, Math.round(value)))
}

/** Clamps a raw victory-point value to lobby bounds (matches {@link roomSettingsSchema}). */
export function clampVictoryPoints(raw: number, fallback: number = DEFAULT_VP_TO_WIN): number {
	return clampInt(raw, MIN_VP_TO_WIN, MAX_VP_TO_WIN, fallback)
}

/** Clamps a raw turn-timer value to lobby bounds (matches {@link roomSettingsSchema}). */
export function clampTurnTimerSeconds(
	raw: number,
	fallback: number = DEFAULT_TURN_TIMER_SECONDS,
): number {
	return clampInt(raw, MIN_TURN_TIMER_SECONDS, MAX_TURN_TIMER_SECONDS, fallback)
}

/**
 * Normalizes a partial settings update for the lobby UI before sending to the server.
 * Numeric fields are clamped to schema bounds; the result is validated with {@link parseRoomSettings}.
 */
export function clampRoomSettingsPatch(
	current: RoomSettings,
	patch: Partial<RoomSettings>,
): Partial<RoomSettings> {
	const normalized: Partial<RoomSettings> = {}
	if (patch.victoryPoints !== undefined) {
		normalized.victoryPoints = clampVictoryPoints(patch.victoryPoints, current.victoryPoints)
	}
	if (patch.turnTimerSeconds !== undefined) {
		normalized.turnTimerSeconds = clampTurnTimerSeconds(
			patch.turnTimerSeconds,
			current.turnTimerSeconds,
		)
	}
	const parsed = parseRoomSettings(normalized, current)
	if (Result.isError(parsed)) return {}
	return normalized
}

/** Validates room settings, optionally merging a patch onto existing values. */
export function parseRoomSettings(
	input: Partial<RoomSettings> | RoomSettings,
	base?: RoomSettings,
): Result<RoomSettings, InvalidSettingsError> {
	const parsed = roomSettingsSchema.safeParse(base ? { ...base, ...input } : input)
	if (parsed.success) return Result.ok(parsed.data)
	const issue = parsed.error.issues[0]
	const field = issue?.path.map(String).join(".") || "settings"
	return Result.err(
		new InvalidSettingsError({
			field,
			message: issue?.message ?? "Invalid room settings",
		}),
	)
}
