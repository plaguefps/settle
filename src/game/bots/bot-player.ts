import { PLAYER_COLORS } from "@/game/state/types"
import { MAX_PLAYERS } from "@/game/types"

export const BOT_USER_ID_PREFIX = "bot:"

export function isBotUserId(userId: string): boolean {
	return userId.startsWith(BOT_USER_ID_PREFIX)
}

export type LobbyPlayer = {
	userId: string
	displayName: string
	isHost: boolean
	ready: boolean
	color: string
	isBot?: boolean
}

export function nextBotDisplayName(players: { displayName: string; isBot?: boolean }[]): string {
	const botCount = players.filter(p => p.isBot).length
	return `Bot ${botCount + 1}`
}

export function createBotPlayer(players: { displayName: string; isBot?: boolean }[]): LobbyPlayer {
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
