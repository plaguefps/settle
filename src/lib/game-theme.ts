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
export const GAME_OCEAN_DEEP = "oklch(0.22 0.1 255)"
export const GAME_GOLD = "oklch(0.78 0.12 85)"
export const GAME_GOLD_MUTED = "oklch(0.62 0.09 80)"
export const GAME_PANEL_BG = "oklch(0.28 0.03 255)"
export const GAME_CANVAS_OCEAN_TOP = "#1e5a8a"
export const GAME_CANVAS_OCEAN_BOTTOM = "#0f2840"
export const GAME_HEX_STROKE = "#2a1810"
export const GAME_NUMBER_HOT = "#b91c1c"
export const GAME_NUMBER_NORMAL = "#1c1917"
export const GAME_PARCHMENT = "#f5f0e1"
export const GAME_PARCHMENT_EDGE = "#c4b89a"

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
