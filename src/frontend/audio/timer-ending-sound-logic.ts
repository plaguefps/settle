export const TIMER_ENDING_WARNING_MS = 5000

export type DeadlineSnapshot = { key: string; expiresAt: number }

export function collectDeadlineSnapshots(publicState: {
	turnDeadlineMs?: number | null
	activeTradeOffers: readonly { id: string; expiresAt: number }[]
}): DeadlineSnapshot[] {
	const deadlines: DeadlineSnapshot[] = []

	if (publicState.turnDeadlineMs != null) {
		deadlines.push({
			key: `turn:${publicState.turnDeadlineMs}`,
			expiresAt: publicState.turnDeadlineMs,
		})
	}

	for (const offer of publicState.activeTradeOffers) {
		deadlines.push({
			key: `trade:${offer.id}:${offer.expiresAt}`,
			expiresAt: offer.expiresAt,
		})
	}

	return deadlines
}

export function isDeadlineInTimerWarningZone(expiresAt: number, now: number): boolean {
	const remainingMs = expiresAt - now
	return remainingMs <= TIMER_ENDING_WARNING_MS && remainingMs > 0
}

export function isAnyDeadlineInTimerWarningZone(
	deadlines: readonly Pick<DeadlineSnapshot, "expiresAt">[],
	now: number,
): boolean {
	return deadlines.some(deadline => isDeadlineInTimerWarningZone(deadline.expiresAt, now))
}

/** Keys for deadlines that have entered the warning zone and should not re-fire until reset. */
export function collectTimerWarningFiredKeys(
	deadlines: readonly DeadlineSnapshot[],
	now: number,
	alreadyFired: ReadonlySet<string>,
): string[] {
	const fired: string[] = []
	for (const { key, expiresAt } of deadlines) {
		if (isDeadlineInTimerWarningZone(expiresAt, now) && !alreadyFired.has(key)) {
			fired.push(key)
		}
	}
	return fired
}

/** Active deadline keys still tracked after pruning expired or removed timers. */
export function pruneInactiveDeadlineKeys(
	deadlines: readonly DeadlineSnapshot[],
	alreadyFired: ReadonlySet<string>,
): Set<string> {
	const activeKeys = new Set(deadlines.map(deadline => deadline.key))
	const next = new Set<string>()
	for (const key of alreadyFired) {
		if (activeKeys.has(key)) next.add(key)
	}
	return next
}
