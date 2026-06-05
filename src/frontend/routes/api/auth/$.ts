import { createFileRoute } from "@tanstack/react-router"
import { Effect } from "effect"
import { Auth } from "@/backend/services/auth"
import { AuthRuntime } from "@/backend/services/layers"

export const Route = createFileRoute("/api/auth/$")({
	server: {
		handlers: {
			GET: ({ request }) =>
				Effect.gen(function* () {
					const auth = yield* Auth
					return yield* Effect.tryPromise(() => auth.handler(request))
				}).pipe(
					Effect.tapCause(cause => Effect.logError(cause)),
					Effect.orDie,
					AuthRuntime.runPromise,
				),
			POST: ({ request }) =>
				Effect.gen(function* () {
					const auth = yield* Auth
					return yield* Effect.tryPromise(() => auth.handler(request))
				}).pipe(
					Effect.tapCause(cause => Effect.logError(cause)),
					Effect.orDie,
					AuthRuntime.runPromise,
				),
		},
	},
})
