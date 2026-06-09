import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { buildingPlacementKey } from "@/frontend/components/board/placement-keys"

function fingerprintBoard(board: ReadonlyBoardSnapshot): string {
	const hexes = board.hexes.map(h => `${h.terrain}:${h.number ?? "n"}`).join(";")
	const ports = board.ports
		.map(p => `${p.type}:${p.resource ?? ""}:${p.intersectionIds[0]}-${p.intersectionIds[1]}`)
		.join(";")
	return `${hexes}|${ports}|${board.robberHexId}`
}

function fingerprintGameState(gameState: GamePublicState | null): string {
	if (!gameState) return "none"
	const roads = gameState.roads
		.map(r => `${r.edgeId}:${r.playerId}`)
		.sort()
		.join(",")
	const buildings = gameState.buildings
		.map(b => `${buildingPlacementKey(b.kind, b.intersectionId)}:${b.playerId}`)
		.sort()
		.join(",")
	const colors = gameState.players
		.map(p => `${p.userId}:${p.color}`)
		.sort()
		.join(",")
	return `${roads}|${buildings}|${colors}`
}

/** Fingerprint for when the static Pixi board layer must rebuild. */
export function boardStaticContentKey(params: {
	board: ReadonlyBoardSnapshot | null
	gameState: GamePublicState | null
	assetsReady: number
}): string {
	if (!params.board) return `${params.assetsReady}|empty`
	return `${params.assetsReady}|${fingerprintBoard(params.board)}|${fingerprintGameState(params.gameState)}`
}

/** Signature for placement-pop keys excluded from the static layer. */
export function animatingKeysSignature(keys: ReadonlySet<string>): string {
	return [...keys].sort().join("|")
}
