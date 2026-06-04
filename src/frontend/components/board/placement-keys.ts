import type { GamePublicState } from "@/shared/game/protocol/state/game"

/** Road placement key. */
export function roadPlacementKey(edgeId: number): string {
	return `road:${edgeId}`
}

/** Building placement key. */
export function buildingPlacementKey(kind: string, intersectionId: number): string {
	return `${kind}:${intersectionId}`
}

/** Collect placement keys. */
export function collectPlacementKeys(gameState: GamePublicState | null): {
	roads: Set<number>
	buildings: Set<string>
} {
	const roads = new Set<number>()
	const buildings = new Set<string>()
	if (!gameState) return { roads, buildings }
	for (const r of gameState.roads) roads.add(r.edgeId)
	for (const b of gameState.buildings) {
		buildings.add(buildingPlacementKey(b.kind, b.intersectionId))
	}
	return { roads, buildings }
}
