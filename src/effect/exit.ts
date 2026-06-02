import { Effect, Exit } from "effect"

/** Runs a synchronous effect to an exit for branching in imperative code. */
export function syncExit<A, E>(effect: Effect.Effect<A, E>): Exit.Exit<A, E> {
	return Effect.runSyncExit(effect)
}

/** True when a synchronous effect succeeds. */
export function isOkSync<A, E>(effect: Effect.Effect<A, E>): boolean {
	return Exit.isSuccess(syncExit(effect))
}

/** True when a synchronous effect fails. */
export function isErrSync<A, E>(effect: Effect.Effect<A, E>): boolean {
	return Exit.isFailure(syncExit(effect))
}
