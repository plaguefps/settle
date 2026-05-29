import type { GamePublicState } from "@/game/protocol/messages"

const FALLBACK_COLOR = "#ffffff"

export function buildPlayerColorLookup(gameState: GamePublicState | null): Map<string, string> {
	const map = new Map<string, string>()
	if (!gameState) return map
	for (const player of gameState.players) {
		map.set(player.userId, player.color)
	}
	return map
}

export function playerColor(lookup: Map<string, string>, playerId: string): string {
	return lookup.get(playerId) ?? FALLBACK_COLOR
}
