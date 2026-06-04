import type { GamePublicState } from "@/shared/game/protocol/state/game"

const FALLBACK_COLOR = "#ffffff"
const COLOR_FINGERPRINT_SEP = "|"

/** Sorted unique player colors. */
export function sortedUniquePlayerColors(players: GamePublicState["players"]): string[] {
	return [...new Set(players.map(p => p.color))].sort()
}

/** Stable cache key for board piece SVG loads (sorted unique hex colors). */
export function fingerprintPlayerColors(players: GamePublicState["players"]): string {
	return sortedUniquePlayerColors(players).join(COLOR_FINGERPRINT_SEP)
}

/** Parses player color fingerprint. */
export function parsePlayerColorFingerprint(fingerprint: string): string[] {
	return fingerprint ? fingerprint.split(COLOR_FINGERPRINT_SEP) : []
}

/** Build player color lookup. */
export function buildPlayerColorLookup(gameState: GamePublicState | null): Map<string, string> {
	const map = new Map<string, string>()
	if (!gameState) return map
	for (const player of gameState.players) {
		map.set(player.userId, player.color)
	}
	return map
}

/** Player color. */
export function playerColor(lookup: Map<string, string>, playerId: string): string {
	return lookup.get(playerId) ?? FALLBACK_COLOR
}
