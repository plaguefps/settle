import { scalePx } from "@/shared/game/board/pixel-scale"
import { GAME_OCEAN } from "@/shared/lib/game-theme"

export const BOARD_HEX_SIZE = 100

export const BOARD_OCEAN = GAME_OCEAN

export function boardPx(valueAtBase: number): number {
	return scalePx(BOARD_HEX_SIZE, valueAtBase)
}

export const NUMBER_TOKEN_STYLE = {
	normal: { radius: 17, font: 17, stackGap: 4 },
	hot: { radius: 20, font: 20, stackGap: 5 },
} as const

export const NUMBER_TOKEN_LIFT = 4
export const NUMBER_TOKEN_STACK_DOWN = 2
export const NUMBER_TOKEN_PIP_RADIUS = 1.5
export const NUMBER_TOKEN_PIP_SPACING = 5
export const NUMBER_TOKEN_STROKE = 1

export const HEX_PICK_RADIUS = boardPx(42)
export const SETTLEMENT_ICON_SIZE = boardPx(36)
export const CITY_ICON_SIZE = boardPx(44)
export const ROAD_SEGMENT_COVER = 0.72
export const ROAD_SEGMENT_HEIGHT = boardPx(4)
export const ROAD_SEGMENT_EXTEND = boardPx(1.5)
export const HEX_BORDER_WIDTH = 1.5
export const BUILDING_SHADOW_RX = 14
export const BUILDING_SHADOW_RY = 5
export const NUMBER_TOKEN_DISC_PX = boardPx(42)
export const ROBBER_ICON_PX = boardPx(40)
export const ROBBER_ICON_Y_OFFSET = 4

export const EDGE_PICK_DISTANCE = boardPx(8)
export const INTERSECTION_PICK_DISTANCE = boardPx(14)
export const EDGE_PICK_ENDPOINT_MARGIN = (1 - ROAD_SEGMENT_COVER) / 2

export const PULSE_RADIUS_MIN = boardPx(5)
export const PULSE_RADIUS_RANGE = boardPx(3)
export const PULSE_STROKE_WIDTH = boardPx(2)
