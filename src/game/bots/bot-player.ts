import type { GameState } from "@/game/state/types"
import { PLAYER_COLORS } from "@/game/state/types"
import { MAX_PLAYERS } from "@/game/types"

export const BOT_USER_ID_PREFIX = "bot:"

export function isBotUserId(userId: string): boolean {
	return userId.startsWith(BOT_USER_ID_PREFIX)
}

type BotIdentifiable = { userId: string; isBot?: boolean }

/** Single bot check: explicit lobby flag or `bot:` user id prefix. */
export function isBotPlayer(player: BotIdentifiable): boolean {
	return player.isBot === true || isBotUserId(player.userId)
}

export function nextBotDisplayName(players: BotIdentifiable[]): string {
	const botCount = players.filter(p => isBotPlayer(p)).length
	return `Bot ${botCount + 1}`
}

export function createBotPlayer(players: BotIdentifiable[]): GameState["players"][number] {
	const userId = `${BOT_USER_ID_PREFIX}${crypto.randomUUID()}`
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
