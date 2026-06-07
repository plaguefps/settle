import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import { hexPixelCenter } from "@/frontend/components/board/pixi/hex-coordinates"
import {
	buildingObjectId,
	hexObjectId,
	portObjectId,
	roadObjectId,
	type BoardRenderSnapshot,
	type BoardSceneAdapterInput,
} from "@/frontend/components/board/pixi/types"
import { buildPlayerColorLookup, playerColor } from "@/frontend/components/board/player-colors"
import { intersectionPositions } from "@/shared/game/topology/hexes"

/** Converts authoritative game state into an immutable Pixi render snapshot. */
export function boardStateToRenderSnapshot(input: BoardSceneAdapterInput): BoardRenderSnapshot {
	const { board, gameState } = input
	const colorLookup = buildPlayerColorLookup(gameState)
	const positions = intersectionPositions(BOARD_HEX_SIZE)

	const hexes = board.hexes.map((hex, hexId) => ({
		id: hexObjectId(hexId),
		hexId,
		terrain: hex.terrain,
		number: hex.number,
		center: hexPixelCenter(hexId),
	}))

	const ports = board.ports.map((port, portIndex) => ({
		id: portObjectId(portIndex),
		portIndex,
		type: port.type,
		resource: port.resource,
		intersectionIds: port.intersectionIds,
	}))

	const roads = gameState.roads.map(road => ({
		id: roadObjectId(road.edgeId),
		edgeId: road.edgeId,
		playerId: road.playerId,
		color: playerColor(colorLookup, road.playerId),
	}))

	const buildings = gameState.buildings.map(building => {
		const pos = positions[building.intersectionId] ?? { x: 0, y: 0 }
		return {
			id: buildingObjectId(building.intersectionId),
			intersectionId: building.intersectionId,
			playerId: building.playerId,
			kind: building.kind,
			color: playerColor(colorLookup, building.playerId),
			position: pos,
		}
	})

	const playerColors: Record<string, string> = {}
	for (const player of gameState.players) {
		playerColors[player.userId] = player.color
	}

	return {
		board,
		hexes,
		ports,
		roads,
		buildings,
		robberHexId: board.robberHexId,
		playerColors,
		highlights: {
			selectableHexIds: input.selectableHexes ?? [],
			selectableEdgeIds: input.selectableEdges ?? [],
			selectableIntersectionIds: input.selectableIntersections ?? [],
			highlightEdgeIds: input.highlightEdges ?? [],
			highlightIntersectionIds: input.highlightIntersections ?? [],
			diceHighlightTotal: gameState.lastDice ? gameState.lastDice[0] + gameState.lastDice[1] : null,
		},
	}
}

/** Fingerprints a snapshot for cheap change detection. */
export function fingerprintRenderSnapshot(snapshot: BoardRenderSnapshot): string {
	const roadKey = snapshot.roads.map(r => `${r.edgeId}:${r.playerId}`).join(",")
	const buildingKey = snapshot.buildings
		.map(b => `${b.intersectionId}:${b.kind}:${b.playerId}`)
		.join(",")
	const highlightKey = [
		snapshot.highlights.diceHighlightTotal,
		snapshot.highlights.selectableHexIds.join("."),
		snapshot.highlights.selectableEdgeIds.join("."),
		snapshot.highlights.selectableIntersectionIds.join("."),
	].join("|")
	return `${snapshot.robberHexId};${roadKey};${buildingKey};${highlightKey}`
}

/** Hex ids that produce on a given dice total (excluding robber hex and desert). */
export function producingHexIdsForTotal(
	board: ReadonlyBoardSnapshot,
	total: number,
	excludeRobberHex = true,
): number[] {
	const ids: number[] = []
	for (let hexId = 0; hexId < board.hexes.length; hexId++) {
		const hex = board.hexes[hexId]
		if (!hex || hex.number !== total) continue
		if (excludeRobberHex && hexId === board.robberHexId) continue
		if (hex.terrain === "desert") continue
		ids.push(hexId)
	}
	return ids
}
