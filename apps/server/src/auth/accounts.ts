// oxlint-disable effecttsgo/unstable-api-usage -- the session's cookies are read from and written to effect/http messages.
import type { RuntimeContext } from "alchemy"
import type { HttpEffect } from "alchemy/Http"
import { BetterAuth, type BetterAuthProps } from "@alchemy.run/better-auth"
import { type Account, authPath } from "@settle/protocol"
import { getSessionCookie } from "better-auth/cookies"
import { Effect, Option } from "effect"
import * as Cookies from "effect/http/Cookies"
import * as HttpEffects from "effect/http/HttpEffect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"

/** How long a request waits to learn who sent it before it goes on as a guest's. */
const patience = "3 seconds"

/** Better Auth for Settle. It has no sign-in provider yet, so nobody can start a session. */
export const authOptions = {
	basePath: authPath,
	// Better Auth builds redirects from the request's host, so it must be one of these.
	baseURL: {
		allowedHosts: ["settle.plague.workers.dev", "localhost:*", "*.localhost:*", "127.0.0.1:*"],
	},
	session: {
		// A signed copy of the session in a second cookie spares most requests the database.
		cookieCache: { enabled: true, maxAge: 5 * 60 },
	},
	advanced: {
		// As the seat cookie is, on localhost too.
		useSecureCookies: true,
		ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
		// The deploy migrates the schema. Checking it here would cost every request several queries.
		database: { validateSchema: false },
	},
} satisfies BetterAuthProps

/** An account as the server knows it. Its id never leaves the server. */
export interface SignedInAccount extends Account {
	readonly id: string
}

/** The accounts the worker's routes reach. */
export interface Accounts {
	/** Better Auth's own routes, under `authPath`. */
	readonly routes: HttpEffect<RuntimeContext>
	/** The account the request is signed in to, or none for a guest. It never fails. */
	readonly current: Effect.Effect<
		Option.Option<SignedInAccount>,
		never,
		RuntimeContext | HttpServerRequest.HttpServerRequest
	>
}

/** The part of Better Auth that accounts are read through. */
interface Sessions {
	readonly fetch: Accounts["routes"]
	readonly auth: Effect.Effect<
		{
			readonly api: {
				readonly getSession: (input: {
					readonly headers: Headers
					readonly returnHeaders: true
				}) => Promise<{
					readonly headers: Headers
					// oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Better Auth answers null for no session; `current` turns it into an Option at once.
					readonly response: { readonly user: SignedInAccount } | null
				}>
			}
		},
		never,
		RuntimeContext
	>
}

/** The accounts that `better` keeps. */
export const accountsOf = (better: Sessions): Accounts => {
	const session = Effect.gen(function* () {
		const request = yield* HttpServerRequest.HttpServerRequest
		const { headers } = yield* HttpServerRequest.toWeb(request)

		// Most requests are a guest's. They need neither Better Auth nor the database.
		if (Option.isNone(Option.fromNullishOr(getSessionCookie(headers)))) return Option.none()

		const auth = yield* better.auth

		const found = yield* Effect.tryPromise(() =>
			auth.api.getSession({ headers, returnHeaders: true }),
		)

		// Better Auth renews the session's cookies as it reads them.
		const renewed = Cookies.fromSetCookie(found.headers.getSetCookie())

		yield* HttpEffects.appendPreResponseHandler((_, response) =>
			response.pipe(HttpServerResponse.mergeCookies(renewed), Effect.succeed),
		)

		return Option.map(Option.fromNullishOr(found.response), ({ user }) => ({
			id: user.id,
			name: user.name,
		}))
	})

	return {
		routes: better.fetch,
		current: session.pipe(
			Effect.timeout(patience),
			// A database that is down must not stop anyone playing.
			Effect.catchCause(cause =>
				Effect.logWarning("Could not read the session; going on as a guest", cause).pipe(
					Effect.as(Option.none<SignedInAccount>()),
				),
			),
		),
	}
}

/** Accounts over the `Database` that the caller provides. */
export const makeAccounts = Effect.map(BetterAuth(authOptions), accountsOf)
