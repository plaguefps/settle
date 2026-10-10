import type { UserId } from "@/shared/types/ids"
import { isBotPlayer } from "@/shared/game/bots/bot-player"

type SeatReadyPlayer = {
	userId: UserId
	ready: boolean
	isBot?: boolean
}

export function allSeatsReady(players: ReadonlyArray<SeatReadyPlayer>): boolean {
	return players.every(player => isBotPlayer(player) || player.ready)
}

export function countSeatsReady(players: ReadonlyArray<SeatReadyPlayer>): number {
	return players.filter(player => isBotPlayer(player) || player.ready).length
}
