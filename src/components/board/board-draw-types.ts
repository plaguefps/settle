import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import type { Terrain } from "@/game/types"

export type BoardRenderParams = {
	hexSize: number
	offsetX: number
	offsetY: number
	board: BoardSnapshot
	gameState: GamePublicState | null
	highlightIntersections: number[]
	highlightEdges: number[]
}

export type BoardPieceImages = {
	settlement: HTMLImageElement
	city: HTMLImageElement
}

export type BoardRenderAssets = {
	terrainImages: Map<Terrain, HTMLImageElement>
	robberImage: HTMLImageElement | null
	numberTokenImage: HTMLImageElement | null
	pieceImages: Map<string, BoardPieceImages>
	roadImages: Map<string, HTMLImageElement>
	portImages: Map<string, HTMLImageElement>
	highlightRoadImage: HTMLImageElement
}
