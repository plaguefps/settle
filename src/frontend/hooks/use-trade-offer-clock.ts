import { useEffect, useState } from "react"
import { TRADE_OFFER_TIMEOUT_MS } from "@/shared/game/trading/trade"

/** React hook for trade offer clock. */
export function useTradeOfferClock(
	active: boolean,
	offer: Pick<{ createdAt: number; expiresAt: number }, "createdAt" | "expiresAt">,
) {
	const [now, setNow] = useState(() => Date.now())

	useEffect(() => {
		if (!active) return
		setNow(Date.now())
		const id = setInterval(() => setNow(Date.now()), 250)
		return () => clearInterval(id)
	}, [active])

	const expired = offer.expiresAt <= now
	const secondsLeft = Math.max(0, Math.ceil((offer.expiresAt - now) / 1000))
	const durationMs = Math.max(offer.expiresAt - offer.createdAt, TRADE_OFFER_TIMEOUT_MS)
	const timeProgress = Math.min(1, Math.max(0, (offer.expiresAt - now) / durationMs))

	return { expired, secondsLeft, timeProgress }
}
