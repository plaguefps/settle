import { volumeToPercent } from "@/frontend/audio/audio-preferences"
import { Slider } from "@/frontend/components/ui/slider"
import { cn } from "@/shared/lib/utils"

type VolumeAdjustmentToastContentProps = {
	volume: number
	muted?: boolean
	className?: string
}

/** Styled master volume readout for the room hotkey toast. */
export function VolumeAdjustmentToastContent({
	volume,
	muted = false,
	className,
}: VolumeAdjustmentToastContentProps) {
	const percent = volumeToPercent(volume)

	return (
		<div
			role="status"
			aria-live="polite"
			aria-label={`Master volume: ${muted ? "muted" : `${percent} percent`}`}
			className={cn(
				"flex w-[min(100vw-2rem,280px)] flex-col gap-2 overflow-hidden rounded-xl border border-border/60 bg-game-panel/95 p-3 text-foreground shadow-md backdrop-blur-sm",
				className,
			)}
		>
			<div className="flex items-center justify-between gap-3">
				<p className="text-sm font-medium">Master volume</p>
				<p className="text-sm font-medium text-muted-foreground tabular-nums">
					{muted ? "Muted" : `${percent}%`}
				</p>
			</div>
			<Slider aria-hidden min={0} max={100} step={1} value={[muted ? 0 : percent]} disabled />
		</div>
	)
}
