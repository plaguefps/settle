import type { Resource } from "@/shared/game/types"

/** Resource labels. */
export const RESOURCE_LABELS: Record<Resource, string> = {
	lumber: "Wood",
	brick: "Brick",
	wool: "Wool",
	grain: "Grain",
	ore: "Ore",
}

/** Game ocean fallback for non-CSS contexts (prefer `var(--game-ocean)` / `bg-game-ocean`). */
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
