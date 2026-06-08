import { useEffect, useState } from "react"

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
	if (remainingMs <= 0) {
		return (
			<span className="shrink-0 rounded-md bg-amber-600/90 px-2 py-0.5 text-xs font-semibold text-white tabular-nums">
				0s
			</span>
		)
	}

	return (
		<span
			className="shrink-0 rounded-md bg-amber-600/90 px-2 py-0.5 text-xs font-semibold text-white tabular-nums"
			aria-live="polite"
			aria-label={`${formatCountdown(remainingMs)} remaining`}
		>
			{formatCountdown(remainingMs)}
		</span>
	)
}
