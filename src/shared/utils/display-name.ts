/** Normalizes a display name with a consistent fallback. */
export function normalizeDisplayName(name: string | null | undefined, fallback = "Player"): string {
	const trimmed = name?.trim()
	return trimmed || fallback
}
