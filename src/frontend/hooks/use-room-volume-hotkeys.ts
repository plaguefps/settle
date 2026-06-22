import { useHotkeys } from "@tanstack/react-hotkeys"
import { useCallback } from "react"
import {
	computeMasterVolumeAdjustment,
	MASTER_VOLUME_HOTKEY_STEP,
} from "@/frontend/audio/adjust-master-volume"
import { audioManager } from "@/frontend/audio/audio-manager"
import { useAudioPreferences } from "@/frontend/audio/use-audio-preferences"
import { showVolumeAdjustmentToast } from "@/frontend/audio/volume-adjustment-toast"

type UseRoomVolumeHotkeysOptions = {
	enabled?: boolean
}

/** Arrow up/down adjusts master volume and shows a transient slider toast. */
export function useRoomVolumeHotkeys({ enabled = true }: UseRoomVolumeHotkeysOptions = {}): void {
	const { setMasterMuted, setMasterVolume } = useAudioPreferences()

	const adjustMasterVolumeBy = useCallback(
		(delta: number) => {
			audioManager.unlock()
			const current = audioManager.getPreferences()
			const adjustment = computeMasterVolumeAdjustment(current, delta)

			if (adjustment.unmute) {
				setMasterMuted(false)
				showVolumeAdjustmentToast(adjustment.volume)
				return
			}

			setMasterVolume(adjustment.volume)
			showVolumeAdjustmentToast(adjustment.volume, { muted: current.masterMuted })
		},
		[setMasterMuted, setMasterVolume],
	)

	const raiseVolume = useCallback(() => {
		adjustMasterVolumeBy(MASTER_VOLUME_HOTKEY_STEP)
	}, [adjustMasterVolumeBy])

	const lowerVolume = useCallback(() => {
		adjustMasterVolumeBy(-MASTER_VOLUME_HOTKEY_STEP)
	}, [adjustMasterVolumeBy])

	useHotkeys([
		{ hotkey: "ArrowUp", callback: raiseVolume, options: { enabled } },
		{ hotkey: "ArrowDown", callback: lowerVolume, options: { enabled } },
	])
}
