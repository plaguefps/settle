import type { Resource, Terrain } from "@/game/types"

export const RESOURCE_LABELS: Record<Resource, string> = {
	lumber: "Wood",
	brick: "Brick",
	wool: "Wool",
	grain: "Grain",
	ore: "Ore",
}

export const TERRAIN_COLORS: Record<Terrain, string> = {
	forest: "#1a6b3a",
	hills: "#c45c26",
	pasture: "#5cb85c",
	fields: "#e6b422",
	mountains: "#6b7b8c",
	desert: "#d4a574",
}

export const RESOURCE_COLORS: Record<Resource, string> = {
	lumber: "#1a6b3a",
	brick: "#c45c26",
	wool: "#5cb85c",
	grain: "#e6b422",
	ore: "#6b7b8c",
}

export const GAME_OCEAN = "oklch(0.32 0.08 250)"

/** Pip count under number tokens (standard Catan distribution). */
export const NUMBER_PIPS: Record<number, number> = {
	2: 1,
	3: 2,
	4: 3,
	5: 4,
	6: 5,
	8: 5,
	9: 4,
	10: 3,
	11: 2,
	12: 1,
}
