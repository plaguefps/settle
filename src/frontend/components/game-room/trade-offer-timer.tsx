import { Progress } from "@/frontend/components/ui/progress"
import { cn } from "@/shared/lib/utils"

type TradeOfferTimerProps = {
	expired: boolean
	timeProgress: number
}

/** Countdown progress bar for an active trade offer. */
export function TradeOfferTimerBar({ expired, timeProgress }: TradeOfferTimerProps) {
	return (
		<Progress
			value={(expired ? 0 : timeProgress) * 100}
			className={cn(
				"gap-0",
				"[&_[data-slot=progress-track]]:h-1 [&_[data-slot=progress-track]]:bg-black/10",
				"[&_[data-slot=progress-indicator]]:transition-[width] [&_[data-slot=progress-indicator]]:duration-300 [&_[data-slot=progress-indicator]]:ease-linear",
				expired
					? "[&_[data-slot=progress-indicator]]:bg-amber-500/70"
					: "[&_[data-slot=progress-indicator]]:bg-emerald-500/80",
			)}
		/>
	)
}
