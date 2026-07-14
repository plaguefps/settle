import type { GameState } from "@/shared/game/protocol/state/game"
import { PLAYER_COLORS } from "@/shared/game/core/state-types"
import { MAX_PLAYERS } from "@/shared/game/types"
import { asUserId, type UserId } from "@/shared/types/ids"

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

/**
 * True when this seat is bot-controlled — native `bot:` id or a human seat
 * handed off via force-override (`players[].isBot`).
 */
export function isAutomatedSeat(
	state: Pick<GameState, "players">,
	userId: UserId | string,
): boolean {
	if (isBotUserId(userId)) return true
	const player = state.players.find(p => p.userId === userId)
	return player?.isBot === true
}

/** Next bot display name. */
export function nextBotDisplayName(players: BotIdentifiable[]): string {
	const botCount = players.filter(p => isBotPlayer(p)).length
	return `Bot ${botCount + 1}`
}

/** Create bot player. */
export function createBotPlayer(players: BotIdentifiable[]): GameState["players"][number] {
	const userId = asUserId(`${BOT_USER_ID_PREFIX}${crypto.randomUUID()}`)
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
