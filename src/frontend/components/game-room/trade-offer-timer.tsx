import { cn } from "@/shared/lib/utils"

type TradeOfferTimerProps = {
	expired: boolean
	timeProgress: number
}

/** Countdown progress bar for an active trade offer. */
export function TradeOfferTimerBar({ expired, timeProgress }: TradeOfferTimerProps) {
	return (
		<div className="h-1 overflow-hidden rounded-full bg-black/10">
			<div
				className={cn(
					"h-full rounded-full transition-[width] duration-300 ease-linear",
					expired ? "bg-amber-500/70" : "bg-emerald-500/80",
				)}
				style={{ width: `${expired ? 0 : timeProgress * 100}%` }}
			/>
		</div>
	)
}
