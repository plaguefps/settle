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
import { describe, expect, it } from "vite-plus/test"
import * as schema from "../persistence/auth-schema"
import { accountsOf, authOptions, type SignedInAccount } from "./accounts"

const host = "settle.plague.workers.dev"

const options = {
	...authOptions,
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

	const accounts = accountsOf(better)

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

	return { client, ask, signIn, queries: () => queries }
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

				expect(found).toEqual(Option.some({ id, name: "Ada" }))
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
