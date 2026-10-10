export function normalizeDisplayName(name: string | null | undefined, fallback = "Player"): string {
	const trimmed = name?.trim()
	return trimmed || fallback
}
