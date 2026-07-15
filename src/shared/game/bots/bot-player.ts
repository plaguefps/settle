import type { GameState } from "@/shared/game/protocol/state/game"
import { PLAYER_COLORS } from "@/shared/game/core/state-types"
import { MAX_PLAYERS } from "@/shared/game/types"
import { asUserId, createUuid, type UserId } from "@/shared/types/ids"

/** Bot user id prefix. */
export const BOT_USER_ID_PREFIX = "bot:"

/** True when bot user id. */
export function isBotUserId(userId: UserId | string): boolean {
	return userId.startsWith(BOT_USER_ID_PREFIX)
}

type BotIdentifiable = { userId: UserId | string; isBot?: boolean }

/** Single bot check: explicit lobby flag or `bot:` user id prefix. */
export function isBotPlayer(player: BotIdentifiable): boolean {
	return player.isBot === true || isBotUserId(player.userId)
}

/** Next bot display name. */
export function nextBotDisplayName(players: BotIdentifiable[]): string {
	const botCount = players.filter(p => isBotPlayer(p)).length
	return `Bot ${botCount + 1}`
}

/** Create bot player. */
export function createBotPlayer(players: BotIdentifiable[]): GameState["players"][number] {
	const userId = asUserId(`${BOT_USER_ID_PREFIX}${createUuid()}`)
	const color = PLAYER_COLORS[players.length % PLAYER_COLORS.length] ?? "#888"
	return {
		userId,
		displayName: nextBotDisplayName(players),
		isHost: false,
		ready: true,
		color,
		isBot: true,
	}
}

/** True when add bot. */
export function canAddBot(playerCount: number): boolean {
	return playerCount < MAX_PLAYERS
}
