import { RuntimeContext } from "alchemy/RuntimeContext"
import { Effect, Layer, ManagedRuntime } from "effect"
import { Auth } from "@/backend/services/auth"

/**
 * TanStack handlers run outside Alchemy's Worker bridge, which is what
 * normally provides `RuntimeContext`. Better Auth reads that service when it
 * builds an instance. The signing secret and the Drizzle client are passed
 * in directly, so these accessors are unused.
 */
export const authRuntimeContext = Layer.succeed(RuntimeContext, {
	Type: "settle.Auth",
	id: "settle",
	env: {},
	get: <T>(_key: string) => Effect.succeed(undefined as T | undefined),
	set: (id: string) => Effect.succeed(id),
})

/** Pre-provisioned runtime for auth/database effects at HTTP boundaries. */
export const AuthRuntime = ManagedRuntime.make(Auth.layer)

/** Runs an auth effect on a request scope so Better Auth can memoize its instance. */
export const runAuth = <A, E>(effect: Effect.Effect<A, E, Auth | RuntimeContext>) =>
	effect.pipe(Effect.provide(authRuntimeContext), Effect.scoped, AuthRuntime.runPromise)
