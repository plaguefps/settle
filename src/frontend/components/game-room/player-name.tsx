import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"

export const DEFAULT_PLAYER_SEAT_COLOR = "#64748b"

export function getPlayerSeatColor(state: GamePublicState, userId: UserId): string {
	return state.players.find(p => p.userId === userId)?.color ?? DEFAULT_PLAYER_SEAT_COLOR
}

export function getPlayerDisplayName(state: GamePublicState, userId: UserId): string {
	return state.players.find(p => p.userId === userId)?.displayName ?? "Unknown"
}

type PlayerNameProps = {
	state: GamePublicState
	userId: UserId
	displayName?: string
}

/** Player display name tinted with their seat color (matches game log and player chips). */
export function PlayerName({ state, userId, displayName }: PlayerNameProps) {
	const name = displayName ?? getPlayerDisplayName(state, userId)
	return (
		<span className="font-semibold" style={{ color: getPlayerSeatColor(state, userId) }}>
			{name}
		</span>
	)
}
