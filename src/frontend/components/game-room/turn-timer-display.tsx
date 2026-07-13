import { useEffect, useState } from "react"
import { Badge } from "@/frontend/components/ui/badge"

type TurnTimerDisplayProps = {
	turnDeadlineMs: number | null | undefined
	isMyTurn: boolean
}

function formatCountdown(remainingMs: number): string {
	const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000))
	if (totalSeconds > 60) {
		const minutes = Math.floor(totalSeconds / 60)
		const seconds = totalSeconds % 60
		return `${minutes}:${seconds.toString().padStart(2, "0")}`
	}
	return `${totalSeconds}s`
}

/** UI for turn timer display. */
export function TurnTimerDisplay({ turnDeadlineMs, isMyTurn }: TurnTimerDisplayProps) {
	const [now, setNow] = useState(() => Date.now())

	useEffect(() => {
		if (!turnDeadlineMs || !isMyTurn) return
		const id = setInterval(() => setNow(Date.now()), 250)
		return () => clearInterval(id)
	}, [turnDeadlineMs, isMyTurn])

	if (!turnDeadlineMs || !isMyTurn) return null

	const remainingMs = turnDeadlineMs - now
	const label = remainingMs <= 0 ? "0s" : formatCountdown(remainingMs)

	return (
		<Badge
			className="shrink-0 border-transparent bg-warning px-2 py-0.5 text-xs font-semibold text-warning-foreground tabular-nums hover:bg-warning"
			aria-live="polite"
			aria-label={`${label} remaining`}
		>
			{label}
		</Badge>
	)
}
