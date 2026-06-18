import type { GamePublicState } from "@/shared/game/protocol/state/game"

export function playerColor(publicState: GamePublicState, userId: string): string {
	return publicState.players.find(p => p.userId === userId)?.color ?? "#64748b"
}

type AnalyticsPlayerNameProps = {
	publicState: GamePublicState
	userId: string
	displayName: string
}

/** Player display name tinted with their seat color (matches game log and player chips). */
export function AnalyticsPlayerName({
	publicState,
	userId,
	displayName,
}: AnalyticsPlayerNameProps) {
	return (
		<span className="font-semibold" style={{ color: playerColor(publicState, userId) }}>
			{displayName}
		</span>
	)
}
