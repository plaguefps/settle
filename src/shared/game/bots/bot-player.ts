import type { GameState } from "@/shared/game/protocol/state/game"
import { PLAYER_COLORS } from "@/shared/game/core/state-types"
import { MAX_PLAYERS } from "@/shared/game/types"
import { asUserId, createUuid, type UserId } from "@/shared/types/ids"

export const BOT_USER_ID_PREFIX = "bot:"

export function isBotUserId(userId: UserId | string): boolean {
	return userId.startsWith(BOT_USER_ID_PREFIX)
}

type BotIdentifiable = { userId: UserId | string; isBot?: boolean }

export function isBotPlayer(player: BotIdentifiable): boolean {
	return player.isBot === true || isBotUserId(player.userId)
}

export function nextBotDisplayName(players: BotIdentifiable[]): string {
	const botCount = players.filter(p => isBotPlayer(p)).length
	return `Bot ${botCount + 1}`
}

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

export function canAddBot(playerCount: number): boolean {
	return playerCount < MAX_PLAYERS
}
