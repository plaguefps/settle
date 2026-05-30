import type { GamePublicState } from "@/game/protocol/messages"
import { getPlayersOnHex } from "@/game/rules/validators"

/** Player who can be stolen from after moving the robber to a hex. */
export type StealTarget = {
	userId: string
	displayName: string
}

/** Opponents on `hexId` with at least one resource card (eligible steal targets). */
export function listStealTargetsOnHex(
	publicState: GamePublicState,
	hexId: number,
	thiefId: string,
): StealTarget[] {
	const onHex = getPlayersOnHex({ buildings: publicState.buildings }, hexId)
	return onHex
		.filter(g => g.playerId !== thiefId)
		.filter(g => {
			const count = publicState.playerStates.find(p => p.userId === g.playerId)?.resourceCount ?? 0
			return count > 0
		})
		.map(g => ({
			userId: g.playerId,
			displayName:
				publicState.players.find(p => p.userId === g.playerId)?.displayName ?? g.playerId,
		}))
}
