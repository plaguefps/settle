import type { GamePublicState, PlayerPrivateState } from "@/game/state/game-schemas"
import type { GameState } from "@/game/state/game-schemas"
import { toPlayerPrivateState, toPublicState } from "@/game/state/types"

/** Bot view. */
export type BotView = {
	public: GamePublicState
	private: PlayerPrivateState
	selfId: string
}

/** Build bot view. */
export function buildBotView(state: GameState, botId: string): BotView | null {
	const priv = toPlayerPrivateState(state, botId)
	if (!priv) return null
	return {
		public: toPublicState(state, botId),
		private: priv,
		selfId: botId,
	}
}

/** Ensures BotView does not expose opponent hidden hand or dev card types. */
export function assertBotViewIntegrity(view: BotView, state: GameState, botId: string): void {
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
	const opponentWithTrueVp = view.public.playerStates.find(
		p => p.userId !== botId && p.trueVictoryPoints != null,
	)
	if (opponentWithTrueVp) {
		throw new Error("Opponent trueVictoryPoints leaked")
	}
}
