import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { getPlayersOnHex } from "@/shared/game/building/validators"
import { playerIdToUserId, userIdToPlayerId } from "@/shared/types/ids"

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
	const thiefBoardId = userIdToPlayerId(thiefId)
	const onHex = getPlayersOnHex({ buildings: [...publicState.buildings] }, hexId)
	return onHex.flatMap(g => {
		if (g.playerId === thiefBoardId) return []
		const userId = playerIdToUserId(g.playerId)
		const count = publicState.playerStates.find(p => p.userId === userId)?.resourceCount ?? 0
		if (count <= 0) return []
		return [
			{
				userId,
				displayName: publicState.players.find(p => p.userId === userId)?.displayName ?? userId,
			},
		]
	})
}
