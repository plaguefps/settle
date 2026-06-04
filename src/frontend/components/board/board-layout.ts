import { scalePx } from "@/shared/game/board/pixel-scale"
import { GAME_OCEAN } from "@/shared/lib/game-theme"

/** Center-to-vertex hex radius on the board canvas (pixels). */
export const BOARD_HEX_SIZE = 100

/** Board ocean. */
export const BOARD_OCEAN = GAME_OCEAN

/** Board px. */
export function boardPx(valueAtBase: number): number {
	return scalePx(BOARD_HEX_SIZE, valueAtBase)
}

/** Number token geometry tuned at {@link BOARD_HEX_SIZE} baseline (50px hex). */
export const NUMBER_TOKEN_STYLE = {
	normal: { radius: 17, font: 17, stackGap: 4 },
	hot: { radius: 20, font: 20, stackGap: 5 },
} as const

/** Number token lift. */
export const NUMBER_TOKEN_LIFT = 4
/** Number token stack down. */
export const NUMBER_TOKEN_STACK_DOWN = 2
/** Number token pip radius. */
export const NUMBER_TOKEN_PIP_RADIUS = 1.5
/** Number token pip spacing. */
export const NUMBER_TOKEN_PIP_SPACING = 5
/** Number token stroke. */
export const NUMBER_TOKEN_STROKE = 1

/** Hex pick radius. */
export const HEX_PICK_RADIUS = boardPx(42)
/** Settlement icon size. */
export const SETTLEMENT_ICON_SIZE = boardPx(36)
/** City icon size. */
export const CITY_ICON_SIZE = boardPx(44)
/** Fraction of edge length covered by the road sprite (rest is intersection margin). */
export const ROAD_SEGMENT_COVER = 0.72
/** Road segment height. */
export const ROAD_SEGMENT_HEIGHT = boardPx(4)
/** Road segment extend. */
export const ROAD_SEGMENT_EXTEND = boardPx(1.5)
/** Road highlight glow. */
export const ROAD_HIGHLIGHT_GLOW = 10
/** Hex border width. */
export const HEX_BORDER_WIDTH = 1.5
/** Building shadow rx. */
export const BUILDING_SHADOW_RX = 14
/** Building shadow ry. */
export const BUILDING_SHADOW_RY = 5
/** Number token disc px. */
export const NUMBER_TOKEN_DISC_PX = boardPx(42)
/** Robber icon px. */
export const ROBBER_ICON_PX = boardPx(40)
/** Robber icon y offset. */
export const ROBBER_ICON_Y_OFFSET = 4

/** Highlight intersection stroke. */
export const HIGHLIGHT_INTERSECTION_STROKE = boardPx(3)
/** Highlight intersection radius. */
export const HIGHLIGHT_INTERSECTION_RADIUS = boardPx(14)

/** Edge pick distance. */
export const EDGE_PICK_DISTANCE = boardPx(12)
/** Intersection pick distance. */
export const INTERSECTION_PICK_DISTANCE = boardPx(20)

/** Pulse radius min. */
export const PULSE_RADIUS_MIN = boardPx(8)
/** Pulse radius range. */
export const PULSE_RADIUS_RANGE = boardPx(10)
/** Pulse stroke width. */
export const PULSE_STROKE_WIDTH = boardPx(2.5)
