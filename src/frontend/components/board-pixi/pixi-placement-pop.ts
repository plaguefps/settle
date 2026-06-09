import type {
	BoardRenderAssets,
	BoardRenderParams,
	PlacementScaleMap,
} from "@/frontend/components/board/board-draw-types"
import { Container } from "pixi.js"
import {
	addBuildingsLayer,
	addRoadsLayer,
} from "@/frontend/components/board-pixi/pixi-board-pieces"
import { intersectionPositions } from "@/shared/game/topology/hexes"

/** Roads/buildings mid placement-pop (excluded from the static layer). */
export function syncPixiPlacementPop(
	container: Container,
	params: BoardRenderParams,
	assets: BoardRenderAssets,
	placementScales: PlacementScaleMap,
	animatingKeys: ReadonlySet<string>,
) {
	container.removeChildren().forEach(child => child.destroy({ children: true }))

	if (!params.gameState || animatingKeys.size === 0) return

	const { hexSize, offsetX, offsetY, gameState, playerColors } = params
	const positions = intersectionPositions(hexSize)
	const only = { onlyPlacementKeys: animatingKeys }

	addRoadsLayer(
		container,
		gameState,
		positions,
		offsetX,
		offsetY,
		assets.roadTextures,
		playerColors,
		placementScales,
		only,
	)
	addBuildingsLayer(
		container,
		gameState,
		positions,
		offsetX,
		offsetY,
		assets.pieceImages,
		playerColors,
		placementScales,
		only,
	)
}
