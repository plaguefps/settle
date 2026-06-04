import { Cause, Effect, Exit } from "effect"

/** Runs a synchronous effect and returns the success value, throwing on failure. */
export function runOk<A, E>(effect: Effect.Effect<A, E>): A {
	const exit = Effect.runSyncExit(effect)
	if (Exit.isFailure(exit)) throw Cause.squash(exit.cause)
	return exit.value
}

/** Runs a synchronous effect and returns its failure, or `undefined` on success. */
export function runErr<A, E extends { _tag: string }>(effect: Effect.Effect<A, E>): E | undefined {
	const exit = Effect.runSyncExit(effect)
	if (Exit.isSuccess(exit)) return undefined
	return Cause.squash(exit.cause) as E
}

/** Runs a synchronous effect and returns the full exit. */
export function runExit<A, E>(effect: Effect.Effect<A, E>): Exit.Exit<A, E> {
	return Effect.runSyncExit(effect)
}

/** Result-shaped wrapper for migrating tests off better-result. */
export function runResult<A, E>(
	effect: Effect.Effect<A, E>,
): { ok: true; value: A } | { ok: false; error: E } {
	const exit = Effect.runSyncExit(effect) as Exit.Exit<A, E>
	if (Exit.isSuccess(exit)) return { ok: true, value: exit.value }
	return { ok: false, error: Cause.squash(exit.cause) as E }
}

/** True when the effect succeeds. */
export function isOk<A, E>(effect: Effect.Effect<A, E>): boolean {
	return Exit.isSuccess(Effect.runSyncExit(effect))
}

/** True when the effect fails. */
export function isErr<A, E>(effect: Effect.Effect<A, E>): boolean {
	return Exit.isFailure(Effect.runSyncExit(effect))
}

/** Unwraps a successful effect in tests, throwing on failure. */
export function unwrapOk<A, E>(exit: Exit.Exit<A, E>): A {
	if (Exit.isFailure(exit)) throw Cause.squash(exit.cause)
	return exit.value
}

/** Unwraps a failed effect in tests, throwing on success. */
export function unwrapErr<A, E>(exit: Exit.Exit<A, E>): E {
	if (Exit.isSuccess(exit)) throw new Error("expected failure")
	return Cause.squash(exit.cause) as E
}
