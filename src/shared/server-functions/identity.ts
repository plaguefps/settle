import { Effect } from "effect"
import { AuthRuntime } from "@/backend/services/layers"
import { NotAuthenticatedError } from "@/shared/errors/auth"
import { getGuestIdentityFromRequest } from "@/shared/lib/guest-identity"
import { getSessionForRequest } from "@/shared/lib/session"
import { pickPlayerIdentity, type PlayerIdentity } from "@/shared/types/player-identity"

/** Resolves the active player from an auth session or signed guest cookie. */
export const getPlayerIdentityFromRequest = Effect.fnUntraced(function* (
	request: Request,
	secret: string,
) {
	const session = yield* getSessionForRequest(request).pipe(
		Effect.catchTag("NotAuthenticatedError", () => Effect.succeed(null)),
	)
	const guest = yield* Effect.promise(() => getGuestIdentityFromRequest(request, secret))
	const identity = pickPlayerIdentity(session, guest)
	if (identity) return identity

	return yield* new NotAuthenticatedError({ cause: "No player identity for request" })
})

/** Resolves player identity for a request, or null when none is available. */
export async function resolvePlayerIdentity(request: Request): Promise<PlayerIdentity | null> {
	const { env } = await import("cloudflare:workers")
	return getPlayerIdentityFromRequest(request, env.BETTER_AUTH_SECRET).pipe(
		Effect.catchTag("NotAuthenticatedError", () => Effect.succeed(null)),
		AuthRuntime.runPromise,
	)
}
