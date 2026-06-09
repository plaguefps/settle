import type {
	BoardRenderAssets,
	BoardRenderParams,
} from "@/frontend/components/board/board-draw-types"
import { Container } from "pixi.js"
import {
	addBuildingsLayer,
	addRobber,
	addRoadsLayer,
} from "@/frontend/components/board-pixi/pixi-board-pieces"
import { addPortLayer } from "@/frontend/components/board-pixi/pixi-board-ports"
import {
	addHexBordersLayer,
	addTerrainLayer,
} from "@/frontend/components/board-pixi/pixi-board-terrain"
import { addNumberToken } from "@/frontend/components/board-pixi/pixi-board-tokens"
import { hexCenter, HEX_COUNT, intersectionPositions } from "@/shared/game/topology/hexes"

export type PixiStaticLayerState = {
	contentKey: string
	excludeAnimKeys: string
}

/** Rebuild static board children when content or animating keys change. */
export function syncPixiBoardStatic(
	container: Container,
	state: PixiStaticLayerState | null,
	contentKey: string,
	excludeAnimKeys: string,
	params: BoardRenderParams,
	assets: BoardRenderAssets,
	animatingKeys: ReadonlySet<string>,
): PixiStaticLayerState {
	const needsRebuild =
		!state || state.contentKey !== contentKey || state.excludeAnimKeys !== excludeAnimKeys

	if (!needsRebuild) return state

	container.removeChildren().forEach(child => child.destroy({ children: true }))

	const { hexSize, offsetX, offsetY, board, gameState, playerColors } = params
	const positions = intersectionPositions(hexSize)
	const skipKeys = animatingKeys.size > 0 ? animatingKeys : undefined

	addTerrainLayer(container, board, hexSize, offsetX, offsetY, assets.terrainTextures)
	addHexBordersLayer(container, hexSize, offsetX, offsetY)

	for (let h = 0; h < HEX_COUNT; h++) {
		const center = hexCenter(h, hexSize)
		const num = board.hexes[h]?.number
		if (num !== null && num !== undefined) {
			addNumberToken(
				container,
				center.x + offsetX,
				center.y + offsetY,
				num,
				assets.numberTokenTexture,
			)
		}
	}

	addPortLayer(
		container,
		board.ports,
		positions,
		offsetX,
		offsetY,
		hexSize,
		assets.resourceTextures,
	)

	if (gameState) {
		addRoadsLayer(
			container,
			gameState,
			positions,
			offsetX,
			offsetY,
			assets.roadTextures,
			playerColors,
			undefined,
			skipKeys ? { skipPlacementKeys: skipKeys } : undefined,
		)
		addBuildingsLayer(
			container,
			gameState,
			positions,
			offsetX,
			offsetY,
			assets.pieceImages,
			playerColors,
			undefined,
			skipKeys ? { skipPlacementKeys: skipKeys } : undefined,
		)
	}

	if (assets.robberTexture) {
		addRobber(
			container,
			board.robberHexId,
			hexSize,
			offsetX,
			offsetY,
			assets.robberTexture,
			hexCenter,
		)
	}

	return { contentKey, excludeAnimKeys }
}
