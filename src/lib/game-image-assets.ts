import type { Resource, Terrain } from "@/game/types"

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

/** Horizontal road segment; tinted per player when rasterized. */
export const BOARD_ROAD_SEGMENT_URL = "/board/road-segment.svg"

const PORT_BASE = "/board/ports"

export const BOARD_PORT_URL = {
	generic_3: `${PORT_BASE}/generic-3.svg`,
	special_2: {
		lumber: `${PORT_BASE}/special-2-lumber.svg`,
		brick: `${PORT_BASE}/special-2-brick.svg`,
		wool: `${PORT_BASE}/special-2-wool.svg`,
		grain: `${PORT_BASE}/special-2-grain.svg`,
		ore: `${PORT_BASE}/special-2-ore.svg`,
	},
} as const

export function boardPortImageUrl(
	type: "generic_3" | "special_2",
	resource: Resource | null,
): string {
	if (type === "generic_3") return BOARD_PORT_URL.generic_3
	return BOARD_PORT_URL.special_2[resource ?? "lumber"]
}

export function boardPortImageKey(
	type: "generic_3" | "special_2",
	resource: Resource | null,
): string {
	return type === "generic_3" ? "generic_3" : `special_2:${resource ?? "unknown"}`
}
