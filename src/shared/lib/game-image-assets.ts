import type { Resource, Terrain } from "@/shared/game/types"

/** Terrain hex art in `public/terrains/`. */
export const TERRAIN_IMAGE_URL: Record<Terrain, string> = {
	forest: "/terrains/ui_terrain_forest.webp",
	hills: "/terrains/ui_terrain_hills.webp",
	pasture: "/terrains/ui_terrain_pasture.webp",
	fields: "/terrains/ui_terrain_fields.webp",
	mountains: "/terrains/ui_terrain_mountains.webp",
	desert: "/terrains/ui_terrain_desert.webp",
}

/** Resource card art in `public/resources/`. */
export const RESOURCE_IMAGE_URL: Record<Resource, string> = {
	lumber: "/resources/ui_resource_lumber.webp",
	brick: "/resources/ui_resource_brick.webp",
	wool: "/resources/ui_resource_wool.webp",
	grain: "/resources/ui_resource_grain.webp",
	ore: "/resources/ui_resource_ore.webp",
}

/** Wood number disc (shared hot/normal; canvas tints digits). */
export const BOARD_NUMBER_TOKEN_URL = "/board/number-token.svg"

/** Neutral robber pawn rasterized from SVG. */
export const BOARD_ROBBER_URL = "/board/robber.svg"
