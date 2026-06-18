import type { GameState } from "@/shared/game/protocol/state/game"
import { Effect } from "effect"
import { MinPlayersError, NotReadyError } from "@/shared/errors/lobby"
import { allSeatsReady } from "@/shared/game/core/seat-ready"
import { MIN_PLAYERS } from "@/shared/game/types"

type SeatPlayer = Parameters<typeof allSeatsReady>[0][number]

/** True when seated player count and ready flags allow starting or rematching. */
export function seatsCanBeginMatch(players: ReadonlyArray<SeatPlayer>): boolean {
	return players.length >= MIN_PLAYERS && allSeatsReady(players)
}

/** True when the seated player count and ready flags allow starting or rematching. */
export function canBeginMatch(state: GameState): boolean {
	return seatsCanBeginMatch(state.players)
}

/** Validates player count and ready flags before lobby start or finished-phase rematch. */
export function assertCanBeginMatch(state: GameState) {
	return Effect.gen(function* () {
		if (state.players.length < MIN_PLAYERS) {
			return yield* new MinPlayersError({
				current: state.players.length,
				required: MIN_PLAYERS,
			})
		}
		if (!allSeatsReady(state.players)) {
			return yield* new NotReadyError({ message: "All players must be ready" })
		}
	})
}
