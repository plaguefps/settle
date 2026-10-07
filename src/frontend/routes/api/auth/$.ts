import { createFileRoute } from "@tanstack/react-router"
import { Effect } from "effect"
import { Auth } from "@/backend/services/auth"
import { runAuth } from "@/backend/services/layers"

const handleAuth = (request: Request) =>
	Effect.gen(function* () {
		const auth = yield* Auth
		const instance = yield* auth.auth
		return yield* Effect.tryPromise(() => instance.handler(request))
	}).pipe(
		Effect.tapCause(cause => Effect.logError(cause)),
		Effect.orDie,
		runAuth,
	)

export const Route = createFileRoute("/api/auth/$")({
	server: {
		handlers: {
			GET: ({ request }) => handleAuth(request),
			POST: ({ request }) => handleAuth(request),
		},
	},
})
