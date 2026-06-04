import type { GameState } from "@/shared/game/protocol/state/game"
import { botEndTurnDecision, pickNextBotAction } from "@/shared/game/bots/choose-action"
import { applyAction } from "@/shared/game/core/apply-action"
import { runOk, runResult } from "../../../helpers/effect"

/** Picks the next bot action, matching GameRoomDO fallback when the bot can end. */
export function pickBotDecision(state: GameState) {
	return runOk(pickNextBotAction(state)) ?? botEndTurnDecision(state)
}

/** Applies one bot step (picker + optional end_turn fallback). */
export function applyBotDecision(state: GameState) {
	const decision = pickBotDecision(state)
	if (!decision) return { ok: false as const, state }
	const result = runResult(applyAction(state, decision.action, decision.playerId))
	if (result.ok) return { ok: true as const, state: result.value, decision }
	const fallback = botEndTurnDecision(state)
	if (!fallback) return { ok: false as const, state }
	const end = runResult(applyAction(state, fallback.action, fallback.playerId))
	if (!end.ok) return { ok: false as const, state }
	return { ok: true as const, state: end.value, decision: fallback }
}
