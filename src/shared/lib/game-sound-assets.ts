/** One-shot SFX in `public/sounds/` (dice uses a separate sprite-backed Howl). */
export const SOUND_URL = {
	road_built: "/sounds/road_built.mp3",
	building_built: "/sounds/building_built.mp3",
	robber: "/sounds/robber.mp3",
	move_robber: "/sounds/move_robber.mp3",
	trade_offered: "/sounds/trade_offered.mp3",
	trade_completed: "/sounds/trade_completed.mp3",
	bonus_earned: "/sounds/bonus_earned.mp3",
	timer_ending: "/sounds/timer_ending.mp3",
	your_turn: "/sounds/your_turn.mp3",
	achievement_earned: "/sounds/achievement_earned.mp3",
	chat_message: "/sounds/chat_message.mp3",
} as const

export type SoundId = keyof typeof SOUND_URL

/** Loaded on first play; not preloaded at session start. */
export const RESERVED_SOUND_IDS = [
	"achievement_earned",
	"chat_message",
] as const satisfies readonly SoundId[]

const reservedSoundIdSet = new Set<string>(RESERVED_SOUND_IDS)

export function isReservedSoundId(id: SoundId): boolean {
	return reservedSoundIdSet.has(id)
}

/** Per-asset volume (0–1) applied on top of the SFX bus. */
export const SOUND_ASSET_VOLUME: Record<SoundId, number> = {
	road_built: 1, // Quiet audio file, so we need to boost it
	building_built: 0.8,
	robber: 0.7,
	move_robber: 0.35,
	trade_offered: 0.8,
	trade_completed: 0.8,
	bonus_earned: 0.8,
	timer_ending: 0.8,
	your_turn: 0.8,
	achievement_earned: 0.8,
	chat_message: 0.8,
}

/** Dice sprite volume (not a SoundId — separate Howl). */
export const DICE_ROLL_ASSET_VOLUME = 0.5

export function getSoundAssetVolume(id: SoundId): number {
	return SOUND_ASSET_VOLUME[id]
}
