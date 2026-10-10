import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { Resource, Terrain } from "@/shared/game/types"
import type { Texture } from "pixi.js"

export type PlacementScaleMap = Map<string, number>

export type BoardRenderParams = {
	hexSize: number
	offsetX: number
	offsetY: number
	board: ReadonlyBoardSnapshot
	gameState: GamePublicState | null
	playerColors: Map<string, string>
}

export type BoardPieceImages = {
	settlement: Texture
	city: Texture
}

export type BoardRenderAssets = {
	terrainTextures: Map<Terrain, Texture>
	resourceTextures: Map<Resource, Texture>
	robberTexture: Texture | null
	numberTokenTexture: Texture | null
	pieceImages: Map<string, BoardPieceImages>
	roadTextures: Map<string, Texture>
}
