// oxlint-disable effecttsgo/unstable-api-usage -- the session's cookies are read from and written to effect/http messages.
import type { RuntimeContext } from "alchemy"
import type { HttpEffect } from "alchemy/Http"
import { BetterAuth, type BetterAuthProps } from "@alchemy.run/better-auth"
import { type Account, authPath, type SignInProvider } from "@settle/protocol"
import { getSessionCookie } from "better-auth/cookies"
import { oAuthProxy } from "better-auth/plugins"
import { Config, Effect, Option, Redacted } from "effect"
import * as Cookies from "effect/http/Cookies"
import * as HttpEffects from "effect/http/HttpEffect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { type Avatar, avatarAt } from "./profile"

/** How long a request waits to learn who sent it before it goes on as a guest's. */
const patience = "3 seconds"

/** Better Auth for Settle, without the providers, whose credentials come from the environment. */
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
	// A player's name and picture are Discord's, so nobody picks either by asking Better Auth.
	disabledPaths: ["/update-user"],
	// Settle keeps the tokens a provider hands out, but never uses them.
	account: { encryptOAuthTokens: true },
	// Where a sign-in ends that failed before Better Auth could tell which page it came from.
	onAPIError: { errorURL: "/" },
	advanced: {
		// As the seat cookie is, on localhost too.
		useSecureCookies: true,
		ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
		// The deploy migrates the schema. Checking it here would cost every request several queries.
		database: { validateSchema: false },
	},
} satisfies BetterAuthProps

/** Each sign-in brings the name and picture up to date. Discord drops a picture that was replaced. */
export const discordOptions = { overrideUserInfoOnSignIn: true } as const

/** An account as the server knows it. Its id and its picture's address never leave the server. */
export interface SignedInAccount extends Account {
	readonly id: string
	readonly avatar: Option.Option<Avatar>
}

/** The accounts the worker's routes reach. */
export interface Accounts {
	/** Better Auth's own routes, under `authPath`. */
	readonly routes: HttpEffect<RuntimeContext>
	/** The ways to sign in that this server holds credentials for. */
	readonly providers: ReadonlyArray<SignInProvider>
	/** The account the request is signed in to, or none for a guest. It never fails. */
	readonly current: Effect.Effect<
		Option.Option<SignedInAccount>,
		never,
		RuntimeContext | HttpServerRequest.HttpServerRequest
	>
}

/** A player as Better Auth keeps them. */
type User = Account & {
	readonly id: string
	// oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Better Auth's own type; `current` turns it into an Option at once.
	readonly image?: string | null | undefined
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
					readonly response: { readonly user: User } | null
				}>
			}
		},
		never,
		RuntimeContext
	>
}

/** The accounts that `better` keeps, for players who sign in with `providers`. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- called with both arguments.
export const accountsOf = (
	better: Sessions,
	providers: ReadonlyArray<SignInProvider>,
): Accounts => {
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
			avatar: Option.flatMap(Option.fromNullishOr(user.image), avatarAt),
		}))
	})

	return {
		routes: better.fetch,
		providers,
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

/**
 * What a preview needs besides `authOptions`. Discord returns players only to addresses it was told
 * of, which a pull request's site is not. So it returns them to `relay`, one preview that stays, and
 * that sends them on. The two trust each other by `secret`.
 */
export const previewOptions = ({
	relay,
	secret,
}: {
	readonly relay: string
	readonly secret: string
}) => ({
	baseURL: { allowedHosts: ["settle-*.plague.workers.dev"] },
	plugins: [oAuthProxy({ productionURL: relay, secret })],
})

/** The relay's address. Only the deploy of a preview sets it. */
const signInRelay = Config.String("SIGN_IN_RELAY").pipe(Config.option)

/** Settle's Discord app. Read during init, so the deploy binds both into the worker's environment. */
const discordApp = Config.all({
	clientId: Config.String("DISCORD_CLIENT_ID"),
	clientSecret: Config.Redacted("DISCORD_CLIENT_SECRET"),
}).pipe(Config.option)

/** Accounts over the `Database` that the caller provides. Without credentials, nobody can sign in. */
export const makeAccounts = Effect.gen(function* () {
	const discord = yield* discordApp
	const relay = yield* signInRelay

	return yield* Option.match(discord, {
		onNone: () => Effect.map(BetterAuth(authOptions), better => accountsOf(better, [])),
		onSome: ({ clientId, clientSecret }) =>
			Effect.map(
				BetterAuth({
					...authOptions,
					...Option.match(relay, {
						onNone: () => ({}),
						// Previews and the relay share the Discord app, so its secret is theirs alone.
						onSome: relay => previewOptions({ relay, secret: Redacted.value(clientSecret) }),
					}),
					socialProviders: {
						discord: {
							...discordOptions,
							clientId,
							clientSecret: Redacted.value(clientSecret),
						},
					},
				}),
				better => accountsOf(better, ["discord"]),
			),
	})
})
