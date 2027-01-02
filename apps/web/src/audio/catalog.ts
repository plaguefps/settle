import { Schema } from "effect"

/** All sound effects available in `public/sounds/`. */
export const SoundId = Schema.Literals([
	"dice-roll",
	"road-built",
	"building-built",
	"robber",
	"move-robber",
	"trade-offered",
	"trade-completed",
	"bonus-earned",
	"your-turn",
	"timer-ending",
	"achievement-earned",
	"chat-message",
	"card-landed",
])

export type SoundId = typeof SoundId.Type

/** One variation slice inside an audio sprite file, in seconds. */
export type SpriteSlice = {
	readonly start: number
	readonly duration: number
}

/** How a sound bite is stored: either a full file or a multi-variation sprite. */
export type SoundSpec = {
	readonly src: string
	/** Level adjustment in decibels before the shared volume control. */
	readonly gainDb: number
	/**
	 * Milliseconds between the change and the sound, so that it is heard as its piece hits the board
	 * or its plaque arrives. It allows for the quiet at the start of the file.
	 */
	readonly after: number
} & (
	| { readonly kind: "full" }
	| { readonly kind: "sprite"; readonly slices: ReadonlyArray<SpriteSlice> }
)

/**
 * The catalog of all 13 sound assets served from `/sounds/*.mp3`.
 * `dice-roll` slices were measured with ffmpeg `-42dB` silence detection.
 */
export const soundCatalog: Record<SoundId, SoundSpec> = {
	"dice-roll": {
		kind: "sprite",
		src: "/sounds/dice_rolls.mp3",
		gainDb: -2,
		after: 0,
		slices: [
			{ start: 0.14, duration: 1.05 },
			{ start: 1.56, duration: 0.77 },
			{ start: 3.06, duration: 0.76 },
			{ start: 4.46, duration: 0.88 },
			{ start: 5.55, duration: 0.71 },
			{ start: 6.85, duration: 1.01 },
			{ start: 8.38, duration: 0.8 },
			{ start: 9.5, duration: 0.82 },
			{ start: 10.7, duration: 0.87 },
		],
	},
	"road-built": { kind: "full", src: "/sounds/road_built.mp3", after: 190, gainDb: 3 },
	"building-built": { kind: "full", src: "/sounds/building_built.mp3", after: 205, gainDb: 0 },
	robber: { kind: "full", src: "/sounds/robber.mp3", after: 0, gainDb: -16 },
	"move-robber": { kind: "full", src: "/sounds/move_robber.mp3", after: 0, gainDb: 0 },
	"trade-offered": { kind: "full", src: "/sounds/trade_offered.mp3", after: 0, gainDb: 0 },
	"trade-completed": { kind: "full", src: "/sounds/trade_completed.mp3", after: 0, gainDb: 2 },
	"bonus-earned": { kind: "full", src: "/sounds/bonus_earned.mp3", after: 835, gainDb: 0 },
	"your-turn": { kind: "full", src: "/sounds/your_turn.mp3", after: 0, gainDb: -4 },
	"timer-ending": { kind: "full", src: "/sounds/timer_ending.mp3", after: 0, gainDb: -2 },
	"achievement-earned": {
		kind: "full",
		src: "/sounds/achievement_earned.mp3",
		after: 0,
		gainDb: -3,
	},
	"chat-message": { kind: "full", src: "/sounds/chat_message.mp3", after: 0, gainDb: 0 },
	// Six page flicks, cut from the end of `trade_completed.mp3` at different speeds. Cards land closer
	// together than one lasts, so many of them run into the sound of pages flipping.
	"card-landed": {
		kind: "sprite",
		src: "/sounds/card_landed.mp3",
		gainDb: 3,
		after: 0,
		slices: [
			{ start: 0.048, duration: 0.15 },
			{ start: 0.298, duration: 0.15 },
			{ start: 0.548, duration: 0.15 },
			{ start: 0.798, duration: 0.15 },
			{ start: 1.048, duration: 0.15 },
			{ start: 1.298, duration: 0.15 },
		],
	},
}
