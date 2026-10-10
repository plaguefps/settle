import { RuntimeContext } from "alchemy/RuntimeContext"
import { Effect, Layer, ManagedRuntime } from "effect"
import { Auth } from "@/backend/services/auth"

export const authRuntimeContext = Layer.succeed(RuntimeContext, {
	Type: "settle.Auth",
	id: "settle",
	env: {},
	get: <T>(_key: string) => Effect.succeed(undefined as T | undefined),
	set: (id: string) => Effect.succeed(id),
})

export const AuthRuntime = ManagedRuntime.make(Auth.layer)

export const runAuth = <A, E>(effect: Effect.Effect<A, E, Auth | RuntimeContext>) =>
	effect.pipe(Effect.provide(authRuntimeContext), Effect.scoped, AuthRuntime.runPromise)
