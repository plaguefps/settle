import { Cause, Effect, Exit } from "effect"

export function runOk<A, E>(effect: Effect.Effect<A, E>): A {
	const exit = Effect.runSyncExit(effect)
	if (Exit.isFailure(exit)) throw Cause.squash(exit.cause)
	return exit.value
}

export function runErr<A, E extends { _tag: string }>(effect: Effect.Effect<A, E>): E | undefined {
	const exit = Effect.runSyncExit(effect)
	if (Exit.isSuccess(exit)) return undefined
	return Cause.squash(exit.cause) as E
}

export function runExit<A, E>(effect: Effect.Effect<A, E>): Exit.Exit<A, E> {
	return Effect.runSyncExit(effect)
}

export function runResult<A, E>(
	effect: Effect.Effect<A, E>,
): { ok: true; value: A } | { ok: false; error: E } {
	const exit = Effect.runSyncExit(effect) as Exit.Exit<A, E>
	if (Exit.isSuccess(exit)) return { ok: true, value: exit.value }
	return { ok: false, error: Cause.squash(exit.cause) as E }
}

export function isOk<A, E>(effect: Effect.Effect<A, E>): boolean {
	return Exit.isSuccess(Effect.runSyncExit(effect))
}

export function isErr<A, E>(effect: Effect.Effect<A, E>): boolean {
	return Exit.isFailure(Effect.runSyncExit(effect))
}

export function unwrapOk<A, E>(exit: Exit.Exit<A, E>): A {
	if (Exit.isFailure(exit)) throw Cause.squash(exit.cause)
	return exit.value
}

export function unwrapErr<A, E>(exit: Exit.Exit<A, E>): E {
	if (Exit.isSuccess(exit)) throw new Error("expected failure")
	return Cause.squash(exit.cause) as E
}
