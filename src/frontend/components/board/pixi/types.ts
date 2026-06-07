import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { BuildingKind, Piece, PortType, Resource, Terrain } from "@/shared/game/types"

/** Stable id for a terrain hex on the board. */
export function hexObjectId(hexId: number): string {
	return `hex-${hexId}`
}

/** Stable id for a port marker. */
export function portObjectId(portIndex: number): string {
	return `port-${portIndex}`
}

/** Stable id for a road segment. */
export function roadObjectId(edgeId: number): string {
	return `road-${edgeId}`
}

/** Stable id for a settlement or city. */
export function buildingObjectId(intersectionId: number): string {
	return `building-${intersectionId}`
}

/** Stable id for the robber pawn. */
export const ROBBER_OBJECT_ID = "robber"

export type BoardRenderHex = {
	id: string
	hexId: number
	terrain: Terrain
	number: number | null
	center: { x: number; y: number }
}

export type BoardRenderPort = {
	id: string
	portIndex: number
	type: PortType
	resource: Resource | null
	intersectionIds: readonly [number, number]
}

export type BoardRenderRoad = {
	id: string
	edgeId: number
	playerId: string
	color: string
}

export type BoardRenderBuilding = {
	id: string
	intersectionId: number
	playerId: string
	kind: BuildingKind
	color: string
	position: { x: number; y: number }
}

export type BoardRenderHighlights = {
	selectableHexIds: number[]
	selectableEdgeIds: number[]
	selectableIntersectionIds: number[]
	highlightEdgeIds: number[]
	highlightIntersectionIds: number[]
	diceHighlightTotal: number | null
}

/** Immutable snapshot consumed by the Pixi board scene. */
export type BoardRenderSnapshot = {
	board: ReadonlyBoardSnapshot
	hexes: BoardRenderHex[]
	ports: BoardRenderPort[]
	roads: BoardRenderRoad[]
	buildings: BoardRenderBuilding[]
	robberHexId: number
	playerColors: Record<string, string>
	highlights: BoardRenderHighlights
}

export type BoardSceneBounds = {
	width: number
	height: number
}

export type PlayerPanelAnchor = {
	playerId: string
	/** Viewport-local coordinates (same space as the Pixi canvas). */
	x: number
	y: number
}

export type GameAnimationEvent =
	| {
			type: "diceRolled"
			playerId: string
			dice: readonly [number, number]
			total: number
			highlightedHexIds: number[]
	  }
	| {
			type: "resourcesProduced"
			playerId: string
			resources: Partial<Record<Resource, number>>
			hexGrants: { hexId: number; resource: Resource; amount: number }[]
	  }
	| {
			type: "resourcesDiscarded"
			playerId: string
			resources: Partial<Record<Resource, number>>
	  }
	| {
			type: "tradeCompleted"
			fromPlayerId: string
			toPlayerId: string
			fromGives: Partial<Record<Resource, number>>
			toGives: Partial<Record<Resource, number>>
	  }
	| {
			type: "robberMoved"
			playerId: string
			hexId: number
			fromHexId: number
	  }
	| {
			type: "resourceStolen"
			thiefId: string
			victimId: string
			resource: Resource | null
	  }
	| {
			type: "buildPlaced"
			playerId: string
			piece: Piece
			edgeId?: number
			intersectionId?: number
	  }
	| {
			type: "turnChanged"
			playerId: string
	  }

export type BoardInteractionEvent =
	| { type: "tileSelected"; hexId: number }
	| { type: "edgeSelected"; edgeId: number }
	| { type: "vertexSelected"; intersectionId: number }
	| { type: "robberTargetSelected"; hexId: number }
	| {
			type: "hoverChanged"
			target:
				| { kind: "hex"; id: number }
				| { kind: "edge"; id: number }
				| { kind: "vertex"; id: number }
				| null
	  }

export type BoardSceneAdapterInput = {
	board: ReadonlyBoardSnapshot
	gameState: GamePublicState
	selectableHexes?: number[]
	selectableEdges?: number[]
	selectableIntersections?: number[]
	highlightEdges?: number[]
	highlightIntersections?: number[]
}
