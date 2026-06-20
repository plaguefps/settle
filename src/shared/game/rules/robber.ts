import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { getPlayersOnHex } from "@/shared/game/building/validators"

/** Player who can be stolen from after moving the robber to a hex. */
export type StealTarget = {
	userId: UserId
	displayName: string
}

/** Opponents on `hexId` with at least one resource card (eligible steal targets). */
export function listStealTargetsOnHex(
	publicState: GamePublicState,
	hexId: number,
	thiefId: UserId,
): StealTarget[] {
	const onHex = getPlayersOnHex({ buildings: [...publicState.buildings] }, hexId)
	return onHex.flatMap(g => {
		if (g.playerId === thiefId) return []
		const userId = g.playerId
		const count = publicState.playerStates.find(p => p.userId === g.playerId)?.resourceCount ?? 0
		if (count <= 0) return []
		return [
			{
				userId,
				displayName: publicState.players.find(p => p.userId === g.playerId)?.displayName ?? userId,
			},
		]
	})
}
