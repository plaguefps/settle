// oxlint-disable effecttsgo/unstable-api-usage -- the tests send effect/http requests through the accounts.
import { BetterAuth } from "@alchemy.run/better-auth"
import { Drizzle } from "@alchemy.run/better-auth/Drizzle"
import { type Client, createClient } from "@libsql/client"
import { RuntimeContext } from "alchemy"
import { testUtils } from "better-auth/plugins"
import { drizzle } from "drizzle-orm/libsql"
import { migrate } from "drizzle-orm/libsql/migrator"
import { Array, Effect, Option, Predicate, String as Str } from "effect"
import * as HttpEffect from "effect/http/HttpEffect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { afterEach, describe, expect, it, vi } from "vite-plus/test"
import * as schema from "../persistence/auth-schema"
import { accountsOf, authOptions, discordOptions, type SignedInAccount } from "./accounts"

const host = "settle.plague.workers.dev"

const options = {
	...authOptions,
	socialProviders: { discord: { ...discordOptions, clientId: "settle", clientSecret: "hush" } },
	secret: "a secret for these tests alone, long enough",
	// Fails if `auth-schema.ts` lacks anything Better Auth needs.
	advanced: { ...authOptions.advanced, database: { validateSchema: true } },
	plugins: [testUtils()],
}

/** Accounts over an in-memory database, and how many queries reached it. */
const setUp = Effect.gen(function* () {
	const client = yield* Effect.acquireRelease(
		Effect.sync(() => createClient({ url: ":memory:" })),
		client => Effect.sync(() => client.close()),
	)

	let queries = 0

	const counted = new Proxy(client, {
		get: (target, key: keyof Client) => {
			if (key === "execute") queries += 1
			const member = target[key]

			return Predicate.isFunction(member) ? member.bind(target) : member
		},
	})

	const db = drizzle({ client: counted, relations: schema.authRelations })

	yield* Effect.promise(() =>
		migrate(db, { migrationsFolder: `${import.meta.dirname}/../../migrations` }),
	)

	const better = yield* BetterAuth(options).pipe(
		Effect.provide(Drizzle(db, { provider: "sqlite", schema })),
	)

	const accounts = accountsOf(better, ["discord"])

	/** Sends `request` to Better Auth's own routes. */
	const send = (request: Request) => {
		const handler = HttpEffect.toWebHandler(
			accounts.routes.pipe(Effect.provide(RuntimeContext.phantom)),
		)

		return Effect.promise(() => handler(request))
	}

	/** Asks who `cookie` belongs to, as a route does, and returns the cookies it set too. */
	const ask = (cookie: string) =>
		Effect.gen(function* () {
			let found = Option.none<SignedInAccount>()

			const handler = HttpEffect.toWebHandler(
				Effect.gen(function* () {
					found = yield* accounts.current

					return HttpServerResponse.empty()
				}).pipe(Effect.provide(RuntimeContext.phantom)),
			)

			const response = yield* Effect.promise(() =>
				handler(new Request(`https://${host}/api/account`, { headers: { cookie, host } })),
			)

			return { found, setCookie: response.headers.getSetCookie() }
		})

	/** Signs a new player in, and returns their id and session cookie. */
	const signIn = Effect.gen(function* () {
		const auth = yield* better.auth
		const { test } = yield* Effect.promise(() => auth.$context)
		const user = yield* Effect.promise(() => test.saveUser(test.createUser({ name: "Ada" })))
		const { cookies } = yield* Effect.promise(() => test.login({ userId: user.id }))

		return {
			id: user.id,
			cookie: Array.join(
				Array.map(cookies, ({ name, value }) => `${name}=${value}`),
				"; ",
			),
		}
	})

	return { client, db, ask, send, signIn, queries: () => queries }
}).pipe(Effect.provide(RuntimeContext.phantom))

type SetUp = Effect.Success<typeof setUp>

const test = (body: (setUp: SetUp) => Effect.Effect<void, never, RuntimeContext>) => () =>
	setUp.pipe(
		Effect.flatMap(body),
		Effect.provide(RuntimeContext.phantom),
		Effect.scoped,
		Effect.runPromise,
	)

describe("current account", () => {
	it(
		"takes a request without a session cookie as a guest's, without a query",
		test(({ ask, queries }) =>
			Effect.gen(function* () {
				const before = queries()
				const { found } = yield* ask("theme=dark")

				expect(found).toEqual(Option.none())
				expect(queries()).toBe(before)
			}),
		),
	)

	it(
		"knows a signed-in player, and renews the short-lived copy of their session",
		test(({ ask, signIn }) =>
			Effect.gen(function* () {
				const { id, cookie } = yield* signIn
				const { found, setCookie } = yield* ask(cookie)

				expect(found).toEqual(Option.some({ id, name: "Ada", avatar: Option.none() }))
				expect(Array.some(setCookie, Str.includes("session_data="))).toBe(true)
				expect(Array.every(setCookie, Str.includes("Secure"))).toBe(true)
			}),
		),
	)

	it(
		"takes a forged session as a guest's",
		test(({ ask, signIn }) =>
			Effect.gen(function* () {
				const { cookie } = yield* signIn
				const { found } = yield* ask(`${cookie}x`)

				expect(found).toEqual(Option.none())
			}),
		),
	)

	it(
		"goes on as a guest when the database is down",
		test(({ ask, client, signIn }) =>
			Effect.gen(function* () {
				const { cookie } = yield* signIn
				client.close()
				const { found } = yield* ask(cookie)

				expect(found).toEqual(Option.none())
			}),
		),
	)
})

/** Discord, which knows one player and gives out one token. A phone-only account has no email address. */
const discord =
	(email: Option.Option<string>, picture = "a1b2"): typeof globalThis.fetch =>
	input => {
		const { href } = new URL(input instanceof Request ? input.url : input)

		if (href === "https://discord.com/api/oauth2/token")
			return Promise.resolve(Response.json({ access_token: "discord-token", token_type: "Bearer" }))

		if (href === "https://discord.com/api/users/%40me")
			return Promise.resolve(
				Response.json({
					id: "80351110224678912",
					username: "ada.l",
					global_name: "Ada Lovelace",
					discriminator: "0",
					avatar: picture,
					verified: true,
					...Option.match(email, { onNone: () => ({}), onSome: email => ({ email }) }),
				}),
			)

		return Promise.reject(new Error(`Nothing answers at ${href}`))
	}

/** The cookies a browser would send back after `response`. */
const kept = (response: Response) =>
	Array.join(
		Array.map(response.headers.getSetCookie(), cookie =>
			Array.headNonEmpty(Str.split(";")(cookie)),
		),
		"; ",
	)

const to = (response: Response) =>
	new URL(
		Option.getOrThrow(Option.fromNullishOr(response.headers.get("location"))),
		`https://${host}`,
	)

/** Goes to Discord from the page at `path` and comes back with `answer`. */
const throughDiscord = ({ send }: SetUp, answer: Readonly<Record<string, string>>) =>
	Effect.gen(function* () {
		const started = yield* send(
			new Request(`https://${host}/api/auth/sign-in/social`, {
				method: "POST",
				headers: { host, origin: `https://${host}`, "content-type": "application/json" },
				body: '{"provider":"discord","callbackURL":"/r/room","errorCallbackURL":"/r/room"}',
			}),
		)

		const { url } = yield* Effect.promise(() => started.json())
		const asked = new URL(url)
		const back = new URL(`https://${host}/api/auth/callback/discord`)

		back.search = new URLSearchParams({
			...answer,
			state: Option.getOrThrow(Option.fromNullishOr(asked.searchParams.get("state"))),
		}).toString()

		const returned = yield* send(new Request(back, { headers: { host, cookie: kept(started) } }))

		return { asked, returned }
	})

describe("signing in with Discord", () => {
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it(
		"names the player as Discord shows them, and returns to the page they left",
		test(setUp =>
			Effect.gen(function* () {
				vi.stubGlobal("fetch", discord(Option.some("ada@example.com")))
				const { asked, returned } = yield* throughDiscord(setUp, { code: "one-time" })

				expect(asked.origin).toBe("https://discord.com")
				expect(asked.searchParams.get("redirect_uri")).toBe(
					`https://${host}/api/auth/callback/discord`,
				)
				expect(to(returned).href).toBe(`https://${host}/r/room`)

				const { found } = yield* setUp.ask(kept(returned))
				expect(Option.map(found, ({ name }) => name)).toEqual(Option.some("Ada Lovelace"))

				const [linked] = yield* Effect.promise(() => setUp.db.query.account.findMany())
				expect(linked?.accessToken).toBeTruthy()
				expect(linked?.accessToken).not.toContain("discord-token")
			}),
		),
	)

	it(
		"brings the picture up to date at the next sign-in, and lets nobody choose their own",
		test(setUp =>
			Effect.gen(function* () {
				const email = Option.some("ada@example.com")

				const avatars = yield* Effect.forEach(
					["a1b2", "c3d4"],
					picture =>
						Effect.gen(function* () {
							vi.stubGlobal("fetch", discord(email, picture))
							const { returned } = yield* throughDiscord(setUp, { code: "one-time" })
							const cookie = kept(returned)

							const refused = yield* setUp.send(
								new Request(`https://${host}/api/auth/update-user`, {
									method: "POST",
									headers: {
										host,
										cookie,
										origin: `https://${host}`,
										"content-type": "application/json",
									},
									body: '{"name":"Red","image":"https://example.com/a.png"}',
								}),
							)

							expect(refused.status).toBe(404)
							const { found } = yield* setUp.ask(cookie)

							return Option.flatMap(found, ({ avatar }) => avatar)
						}),
					{ concurrency: 1 },
				)

				expect(avatars).toEqual([
					Option.some("avatars/80351110224678912/a1b2"),
					Option.some("avatars/80351110224678912/c3d4"),
				])
			}),
		),
	)

	it(
		"returns a player who changed their mind to the page they left, as a guest",
		test(setUp =>
			Effect.gen(function* () {
				const { returned } = yield* throughDiscord(setUp, { error: "access_denied" })

				expect(to(returned).pathname).toBe("/r/room")
				expect(to(returned).searchParams.get("error")).toBe("access_denied")
				const { found } = yield* setUp.ask(kept(returned))
				expect(found).toEqual(Option.none())
			}),
		),
	)

	it(
		"turns away a Discord account without an email address",
		test(setUp =>
			Effect.gen(function* () {
				vi.stubGlobal("fetch", discord(Option.none()))
				const { returned } = yield* throughDiscord(setUp, { code: "one-time" })

				expect(to(returned).searchParams.get("error")).toBe("email_not_found")
			}),
		),
	)

	it(
		"sends a sign-in it knows nothing of to the front page",
		test(({ send }) =>
			Effect.gen(function* () {
				const returned = yield* send(
					new Request(`https://${host}/api/auth/callback/discord?code=x&state=unknown`, {
						headers: { host },
					}),
				)

				expect(to(returned).pathname).toBe("/")
				expect(to(returned).searchParams.has("error")).toBe(true)
			}),
		),
	)
})
