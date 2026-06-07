import type { Resource, Terrain } from "@/shared/game/types"
import { Assets, Texture, type TextureSource } from "pixi.js"
import {
	cityPieceSvg,
	roadSegmentSvg,
	settlementPieceSvg,
} from "@/frontend/components/board/board-piece-svgs"
import {
	BOARD_NUMBER_TOKEN_URL,
	BOARD_ROBBER_URL,
	RESOURCE_IMAGE_URL,
	TERRAIN_IMAGE_URL,
} from "@/shared/lib/game-image-assets"

export type BoardSceneTextures = {
	terrains: Map<Terrain, Texture>
	resources: Map<Resource, Texture>
	numberToken: Texture | null
	robber: Texture | null
	roads: Map<string, Texture>
	settlements: Map<string, Texture>
	cities: Map<string, Texture>
	highlightRoad: Texture | null
}

const HIGHLIGHT_ROAD_COLOR = "#fde047"

async function loadTexture(url: string): Promise<Texture> {
	const source = await Assets.load<TextureSource>(url)
	return Texture.from(source)
}

async function textureFromSvg(svg: string, _width: number, _height: number): Promise<Texture> {
	const blob = new Blob([svg], { type: "image/svg+xml" })
	const url = URL.createObjectURL(blob)
	try {
		return await loadTexture(url)
	} finally {
		URL.revokeObjectURL(url)
	}
}

/** Loads board art used by the Pixi scene. Swap URLs in game-image-assets without code changes. */
export async function loadBoardSceneTextures(playerColors: string[]): Promise<BoardSceneTextures> {
	const terrains = new Map<Terrain, Texture>()
	const resources = new Map<Resource, Texture>()

	await Promise.all([
		...(Object.keys(TERRAIN_IMAGE_URL) as Terrain[]).map(async terrain => {
			terrains.set(terrain, await loadTexture(TERRAIN_IMAGE_URL[terrain]))
		}),
		...(Object.keys(RESOURCE_IMAGE_URL) as Resource[]).map(async resource => {
			resources.set(resource, await loadTexture(RESOURCE_IMAGE_URL[resource]))
		}),
	])

	const [numberToken, robber, highlightRoad] = await Promise.all([
		loadTexture(BOARD_NUMBER_TOKEN_URL).catch(() => null),
		loadTexture(BOARD_ROBBER_URL).catch(() => null),
		textureFromSvg(roadSegmentSvg(HIGHLIGHT_ROAD_COLOR), 100, 10).catch(() => null),
	])

	const roads = new Map<string, Texture>()
	const settlements = new Map<string, Texture>()
	const cities = new Map<string, Texture>()

	await Promise.all(
		playerColors.map(async color => {
			const [road, settlement, city] = await Promise.all([
				textureFromSvg(roadSegmentSvg(color), 100, 10),
				textureFromSvg(settlementPieceSvg(color), 80, 80),
				textureFromSvg(cityPieceSvg(color), 88, 88),
			])
			roads.set(color, road)
			settlements.set(color, settlement)
			cities.set(color, city)
		}),
	)

	return {
		terrains,
		resources,
		numberToken,
		robber,
		roads,
		settlements,
		cities,
		highlightRoad,
	}
}

/** Ensures piece textures exist for any newly seen player colors. */
export async function ensurePlayerPieceTextures(
	textures: BoardSceneTextures,
	playerColors: string[],
): Promise<void> {
	const missing = playerColors.filter(c => !textures.roads.has(c))
	if (missing.length === 0) return

	await Promise.all(
		missing.map(async color => {
			const [road, settlement, city] = await Promise.all([
				textureFromSvg(roadSegmentSvg(color), 100, 10),
				textureFromSvg(settlementPieceSvg(color), 80, 80),
				textureFromSvg(cityPieceSvg(color), 88, 88),
			])
			textures.roads.set(color, road)
			textures.settlements.set(color, settlement)
			textures.cities.set(color, city)
		}),
	)
}
