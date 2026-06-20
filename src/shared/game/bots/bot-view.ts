import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { toPlayerPrivateState, toPublicState } from "@/shared/game/core/state-types"

/** Bot view. */
export type BotView = {
	public: GamePublicState
	private: PlayerPrivateState
	selfId: UserId
}

/** Build bot view. */
export function buildBotView(state: GameState, botId: UserId): BotView | null {
	const priv = toPlayerPrivateState(state, botId)
	if (!priv) return null
	return {
		public: toPublicState(state),
		private: priv,
		selfId: botId,
	}
}

/** Ensures BotView does not expose opponent hidden hand or dev card types. */
export function assertBotViewIntegrity(view: BotView, state: GameState, botId: UserId): void {
	if (view.selfId !== botId) {
		throw new Error("BotView selfId mismatch")
	}
	for (const ps of state.playerStates) {
		if (ps.userId === botId) continue
		const pub = view.public.playerStates.find(p => p.userId === ps.userId)
		if (!pub) continue
		if ("hand" in pub || "devCards" in pub) {
			throw new Error("Opponent secrets leaked into public player state")
		}
		const totalHidden = ps.devCards.filter(c => !c.playedThisTurn).length
		if (pub.devCardCount !== totalHidden) {
			throw new Error("devCardCount mismatch (possible type leak)")
		}
	}
	for (const pub of view.public.playerStates) {
		if ("trueVictoryPoints" in pub) {
			throw new Error("trueVictoryPoints leaked into broadcast-safe public state")
		}
	}
}
