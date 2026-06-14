export const DICE_ROLL_URL = "/sounds/dice_rolls.mp3"

export const DICE_ROLL_COUNT = 9

/** Howler sprite map: [startMs, durationMs] per segment. */
export const DICE_ROLL_SPRITE = {
	roll_1: [167, 833],
	roll_2: [1542, 625],
	roll_3: [3083, 667],
	roll_4: [4458, 667],
	roll_5: [5542, 625],
	roll_6: [6875, 708],
	roll_7: [8375, 750],
	roll_8: [9500, 750],
	roll_9: [10750, 542],
} as const satisfies Record<string, [number, number]>

export const DICE_ROLL_SPRITE_KEYS = [
	"roll_1",
	"roll_2",
	"roll_3",
	"roll_4",
	"roll_5",
	"roll_6",
	"roll_7",
	"roll_8",
	"roll_9",
] as const

export type DiceRollSpriteKey = (typeof DICE_ROLL_SPRITE_KEYS)[number]
