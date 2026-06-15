import { useEffect, useState } from "react"
import { TRADE_OFFER_TIMEOUT_MS } from "@/shared/game/trading/trade"

/** Ticking clock for trade-offer expiry; shared by panel hotkeys and per-offer UI. */
export function useTradeOfferNow(active: boolean): number {
	const [now, setNow] = useState(() => Date.now())

	useEffect(() => {
		if (!active) return
		setNow(Date.now())
		const id = setInterval(() => setNow(Date.now()), 250)
		return () => clearInterval(id)
	}, [active])

	return now
}

type TradeOfferTiming = Pick<{ createdAt: number; expiresAt: number }, "createdAt" | "expiresAt">

/** Derives timer display state from a shared `now` snapshot (no interval). */
export function tradeOfferClockState(now: number, offer: TradeOfferTiming) {
	const expired = offer.expiresAt <= now
	const secondsLeft = Math.max(0, Math.ceil((offer.expiresAt - now) / 1000))
	const durationMs = Math.max(offer.expiresAt - offer.createdAt, TRADE_OFFER_TIMEOUT_MS)
	const timeProgress = Math.min(1, Math.max(0, (offer.expiresAt - now) / durationMs))

	return { expired, secondsLeft, timeProgress }
}
