/** Pause between consecutive bot actions so players can follow along. */
export const BOT_ACTION_DELAY_MS = 450

/** Delay ms. */
export function delayMs(ms: number = BOT_ACTION_DELAY_MS): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, ms))
}
