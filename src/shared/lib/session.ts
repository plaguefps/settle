import { Effect } from "effect"
import { Auth } from "@/backend/services/auth"
import { NotAuthenticatedError } from "@/shared/errors/auth"

/** Returns session for request. */
export const getSessionForRequest = Effect.fnUntraced(function* (request: Request) {
	const auth = yield* Auth
	const session = yield* auth.api
		.getSession({ headers: request.headers })
		.pipe(Effect.mapError(cause => new NotAuthenticatedError({ cause })))

	if (!session) return yield* new NotAuthenticatedError({ cause: "No session exists for request" })

	return session
})

/** App session. */
export type AppSession = Effect.Success<ReturnType<typeof getSessionForRequest>>
