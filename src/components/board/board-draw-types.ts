import type { BoardSnapshot, GamePublicState } from "@/game/protocol/messages"
import type { Resource, Terrain } from "@/game/types"

/** Board render params. */
export type BoardRenderParams = {
	hexSize: number
	offsetX: number
	offsetY: number
	board: BoardSnapshot
	gameState: GamePublicState | null
	playerColors: Map<string, string>
	highlightIntersections: number[]
	highlightEdges: number[]
}

/** Board piece images. */
export type BoardPieceImages = {
	settlement: HTMLImageElement
	city: HTMLImageElement
}

/** Board render assets. */
export type BoardRenderAssets = {
	terrainImages: Map<Terrain, HTMLImageElement>
	resourceImages: Map<Resource, HTMLImageElement>
	robberImage: HTMLImageElement | null
	numberTokenImage: HTMLImageElement | null
	pieceImages: Map<string, BoardPieceImages>
	roadImages: Map<string, HTMLImageElement>
	highlightRoadImage: HTMLImageElement
}
