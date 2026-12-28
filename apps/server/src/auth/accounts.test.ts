// oxlint-disable effecttsgo/unstable-api-usage -- the tests send effect/http requests through the accounts.
import { BetterAuth } from "@alchemy.run/better-auth"
import { Drizzle } from "@alchemy.run/better-auth/Drizzle"
import { type Client, createClient } from "@libsql/client"
import { RuntimeContext } from "alchemy"
import { testUtils } from "better-auth/plugins"
import { drizzle } from "drizzle-orm/libsql"
import { migrate } from "drizzle-orm/libsql/migrator"
import { Array, Effect, Option, Predicate, type Scope, String as Str } from "effect"
import * as HttpEffect from "effect/http/HttpEffect"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import { afterEach, describe, expect, it, vi } from "vite-plus/test"
import * as schema from "../persistence/auth-schema"
import {
	accountsOf,
	authOptions,
	discordOptions,
	previewOptions,
	type SignedInAccount,
} from "./accounts"

const host = "settle.plague.workers.dev"

const options = {
	...authOptions,
	socialProviders: { discord: { ...discordOptions, clientId: "settle", clientSecret: "hush" } },
	// Fails if `auth-schema.ts` lacks anything Better Auth needs.
	advanced: { ...authOptions.advanced, database: { validateSchema: true } },
}

/** The preview that Discord returns every preview's players to. */
const relayHost = "settle-preview.plague.workers.dev"

type Site = ReturnType<typeof previewOptions>

const production: Site = { baseURL: authOptions.baseURL, plugins: [] }

const preview = previewOptions({ relay: `https://${relayHost}`, secret: "hush" })

/** Accounts at `host` over an in-memory database, and how many queries reached it. */
const setUpAt = Effect.fnUntraced(function* (host: string, site: Site) {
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

	const better = yield* BetterAuth({
		...options,
		baseURL: site.baseURL,
		plugins: [testUtils(), ...site.plugins],
		// Every site has one of its own.
		secret: `a secret for ${host} alone, in these tests`,
	}).pipe(Effect.provide(Drizzle(db, { provider: "sqlite", schema })))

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

	return { client, db, host, ask, send, signIn, queries: () => queries }
}, Effect.provide(RuntimeContext.phantom))

const setUp = setUpAt(host, production)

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

/** Leaves for Discord from a page of a site, and returns the address it was sent to. */
const leave = ({ send, host }: SetUp) =>
	Effect.gen(function* () {
		const started = yield* send(
			new Request(`https://${host}/api/auth/sign-in/social`, {
				method: "POST",
				headers: { host, origin: `https://${host}`, "content-type": "application/json" },
				body: `{"provider":"discord","callbackURL":"https://${host}/r/room","errorCallbackURL":"https://${host}/r/room"}`,
			}),
		)

		const { url } = yield* Effect.promise(() => started.json())

		return { asked: new URL(url), cookie: kept(started) }
	})

/** The address that Discord returns a player to, who was sent to `asked`, with its `answer`. */
const comeBack = (asked: URL, answer: Readonly<Record<string, string>>) => {
	const param = (name: string) =>
		Option.getOrThrow(Option.fromNullishOr(asked.searchParams.get(name)))

	const back = new URL(param("redirect_uri"))
	back.search = new URLSearchParams({ ...answer, state: param("state") }).toString()

	return back
}

/** Opens `url` in a browser that holds `cookie`. */
const open = ({ send }: SetUp, url: URL, cookie = "") =>
	send(new Request(url, { headers: { host: url.host, cookie } }))

/** Goes to Discord from a site and comes back with `answer`. */
const throughDiscord = (setUp: SetUp, answer: Readonly<Record<string, string>>) =>
	Effect.gen(function* () {
		const { asked, cookie } = yield* leave(setUp)
		const returned = yield* open(setUp, comeBack(asked, answer), cookie)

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

/** Goes to Discord from a pull request's site and comes back with `answer`, by way of the relay. */
const throughRelay = (answer: Readonly<Record<string, string>>) =>
	Effect.gen(function* () {
		const site = yield* setUpAt("settle-pr-12.plague.workers.dev", preview)
		const relay = yield* setUpAt(relayHost, preview)

		const { asked, cookie } = yield* leave(site)
		// The relay is another site, so the browser sends it none of the first one's cookies.
		const relayed = yield* open(relay, comeBack(asked, answer))

		return { site, relay, asked, cookie, relayed }
	})

describe("signing in on a preview", () => {
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	const run = (body: Effect.Effect<void, never, RuntimeContext | Scope.Scope>) => () =>
		body.pipe(Effect.provide(RuntimeContext.phantom), Effect.scoped, Effect.runPromise)

	it(
		"comes back through the relay, which keeps nothing of the player",
		run(
			Effect.gen(function* () {
				vi.stubGlobal("fetch", discord(Option.some("ada@example.com")))
				const { site, relay, asked, cookie, relayed } = yield* throughRelay({ code: "one-time" })

				expect(asked.searchParams.get("redirect_uri")).toBe(
					`https://${relayHost}/api/auth/callback/discord`,
				)
				expect(to(relayed).host).toBe(site.host)
				expect(to(relayed).href).not.toContain("discord-token")
				const strangers = yield* Effect.promise(() => relay.db.query.user.findMany())
				expect(strangers).toEqual([])

				const returned = yield* open(site, to(relayed), cookie)
				expect(to(returned).href).toBe(`https://${site.host}/r/room`)

				const { found } = yield* site.ask(kept(returned))
				expect(Option.map(found, ({ name }) => name)).toEqual(Option.some("Ada Lovelace"))
			}),
		),
	)

	it(
		"returns a player who changed their mind to the site they left",
		run(
			Effect.gen(function* () {
				const { site, relayed } = yield* throughRelay({ error: "access_denied" })

				expect(to(relayed).searchParams.get("error")).toBe("access_denied")
				expect(to(relayed).host).toBe(site.host)
				expect(to(relayed).pathname).toBe("/r/room")
			}),
		),
	)

	it(
		"signs nobody in to production",
		run(
			Effect.gen(function* () {
				vi.stubGlobal("fetch", discord(Option.some("ada@example.com")))
				const live = yield* setUp
				const { relayed } = yield* throughRelay({ code: "one-time" })
				const forged = to(relayed)
				forged.host = host

				expect((yield* open(live, forged)).status).toBe(404)
			}),
		),
	)
})
