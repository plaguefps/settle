import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import type { SoundId } from "@/shared/lib/game-sound-assets"

export type SoundIntent = { kind: "dice_roll" } | { kind: "sound"; id: SoundId }

function intentsForEntry(entry: GameLogEntry): SoundIntent[] {
	switch (entry.kind) {
		case "rolled": {
			const intents: SoundIntent[] = [{ kind: "dice_roll" }]
			if (entry.dice[0] + entry.dice[1] === 7) {
				intents.push({ kind: "sound", id: "robber" })
			}
			return intents
		}
		case "activated_dev_card":
			return entry.cardType === "knight" ? [{ kind: "sound", id: "robber" }] : []
		case "moved_robber":
			return [{ kind: "sound", id: "move_robber" }]
		case "built":
			return entry.piece === "road"
				? [{ kind: "sound", id: "road_built" }]
				: [{ kind: "sound", id: "building_built" }]
		case "offered_trade":
			return [{ kind: "sound", id: "trade_offered" }]
		case "accepted_trade":
		case "bank_traded":
		case "bought_dev_card":
			return [{ kind: "sound", id: "trade_completed" }]
		case "turn_separator":
		case "got_resources":
		case "hex_produced":
		case "insufficient_stock":
		case "robber_blocked_production":
		case "discarded":
		case "stole":
		case "player_disconnected":
		case "player_reconnected":
			return []
		default: {
			const _exhaustive: never = entry
			return _exhaustive
		}
	}
}

/** Map new action-log entries to sound intents (global SFX for all clients). */
export function collectSoundIntentsFromLogEntries(entries: readonly GameLogEntry[]): SoundIntent[] {
	const intents: SoundIntent[] = []
	for (const entry of entries) {
		intents.push(...intentsForEntry(entry))
	}
	return intents
}
