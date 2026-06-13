import { Howl } from "howler"
import { audioManager } from "@/frontend/audio/audio-manager"
import {
	DICE_ROLL_COUNT,
	DICE_ROLL_SPRITE,
	DICE_ROLL_SPRITE_KEYS,
	DICE_ROLL_URL,
	type DiceRollSpriteKey,
} from "@/shared/lib/dice-roll-sprite"
import {
	DICE_ROLL_ASSET_VOLUME,
	getSoundAssetVolume,
	isReservedSoundId,
	SOUND_URL,
	type SoundId,
} from "@/shared/lib/game-sound-assets"

const howls = new Map<SoundId, Howl>()
let diceRollHowl: Howl | null = null
let diceRollIndex = 0

function canPlay(): boolean {
	return audioManager.isUnlocked() && audioManager.getEffectiveMasterVolume() > 0
}

function getOrCreateHowl(id: SoundId): Howl {
	const existing = howls.get(id)
	if (existing) return existing

	const perAssetVolume = getSoundAssetVolume(id)
	const howl = new Howl({
		src: [SOUND_URL[id]],
		preload: true,
		volume: audioManager.getHowlVolume("sfx", perAssetVolume),
	})
	audioManager.registerHowl(howl, "sfx", perAssetVolume)
	howls.set(id, howl)
	return howl
}

function getOrCreateDiceHowl(): Howl {
	if (diceRollHowl) return diceRollHowl

	const howl = new Howl({
		src: [DICE_ROLL_URL],
		sprite: DICE_ROLL_SPRITE,
		preload: true,
		volume: audioManager.getHowlVolume("sfx", DICE_ROLL_ASSET_VOLUME),
	})
	audioManager.registerHowl(howl, "sfx", DICE_ROLL_ASSET_VOLUME)
	diceRollHowl = howl
	return howl
}

export function preloadAllSfx(): void {
	for (const id of Object.keys(SOUND_URL) as SoundId[]) {
		if (isReservedSoundId(id)) continue
		getOrCreateHowl(id)
	}
	getOrCreateDiceHowl()
}

export function playSound(id: SoundId): void {
	if (!canPlay()) return
	getOrCreateHowl(id).play()
}

export function playTimerEnding(): void {
	if (!canPlay()) return
	getOrCreateHowl("timer_ending").play()
}

export function stopTimerEnding(): void {
	const howl = howls.get("timer_ending")
	if (howl) howl.stop()
}

export function playNextDiceRoll(): void {
	if (!canPlay()) return
	const howl = getOrCreateDiceHowl()
	const spriteKey: DiceRollSpriteKey = DICE_ROLL_SPRITE_KEYS[diceRollIndex]!
	howl.play(spriteKey)
	diceRollIndex = (diceRollIndex + 1) % DICE_ROLL_COUNT
}

export function resetSfxSession(): void {
	diceRollIndex = 0
}
