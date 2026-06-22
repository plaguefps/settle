import { toast } from "sonner"
import { VolumeAdjustmentToastContent } from "@/frontend/audio/volume-adjustment-toast-content"

const VOLUME_TOAST_ID = "room-volume-adjustment"
const VOLUME_TOAST_POSITION = "bottom-left" as const

export function showVolumeAdjustmentToast(
	volume: number,
	options: { muted?: boolean; durationMs?: number } = {},
): void {
	const { muted = false, durationMs = 2000 } = options

	toast.custom(() => <VolumeAdjustmentToastContent volume={volume} muted={muted} />, {
		id: VOLUME_TOAST_ID,
		duration: durationMs,
		position: VOLUME_TOAST_POSITION,
		unstyled: true,
		closeButton: false,
		classNames: {
			toast: "overflow-hidden rounded-xl border-0 bg-transparent p-0 shadow-none",
		},
	})
}
