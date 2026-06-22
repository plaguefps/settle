import type { AudioPreferences } from "@/frontend/audio/audio-preferences"

export const MASTER_VOLUME_HOTKEY_STEP = 0.05

export type MasterVolumeAdjustment = {
	volume: number
	unmute: boolean
}

/** Computes the next master volume after a hotkey step. */
export function computeMasterVolumeAdjustment(
	preferences: Pick<AudioPreferences, "masterVolume" | "masterMuted">,
	delta: number,
): MasterVolumeAdjustment {
	if (preferences.masterMuted && delta > 0) {
		return {
			volume: preferences.masterVolume,
			unmute: true,
		}
	}

	const nextPercent = Math.min(
		100,
		Math.max(0, Math.round(preferences.masterVolume * 100) + Math.round(delta * 100)),
	)

	return {
		volume: nextPercent / 100,
		unmute: false,
	}
}
