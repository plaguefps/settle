import { isBotPlayer } from "@/shared/game/bots/bot-player"

type SeatReadyPlayer = {
	userId: string
	ready: boolean
	isBot?: boolean
}

/** True when every human seat is ready (bots always count as ready). */
export function allSeatsReady(players: ReadonlyArray<SeatReadyPlayer>): boolean {
	return players.every(player => isBotPlayer(player) || player.ready)
}

/** Count of seats ready to start or rematch. */
export function countSeatsReady(players: ReadonlyArray<SeatReadyPlayer>): number {
	return players.filter(player => isBotPlayer(player) || player.ready).length
}
