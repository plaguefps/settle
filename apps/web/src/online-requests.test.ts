// oxlint-disable effecttsgo/unstable-api-usage -- The tests replace effect/http's fetch to play the room server.
import { Effect, Fiber } from "effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import { TestClock } from "effect/testing"
import { describe, expect, it } from "vite-plus/test"
import { Message } from "./main"
import { ClaimSeat, CreateRoom, requestTimeout } from "./online"

const origin = "http://localhost:5199"

const code = "abcdefghijklmnopqrstuvwxyz"

interface Sent {
	readonly method: string
	readonly url: string
	readonly body: string
}

/** A fetch that records each request and answers with `respond`. */
const server = (respond: () => Promise<Response>) => {
	const sent: Array<Sent> = []

	const fetch: typeof globalThis.fetch = async (input, init) => {
		const request = new Request(input, init)
		sent.push({ method: request.method, url: request.url, body: await request.text() })

		return respond()
	}

	return { sent, fetch }
}

const reply = (status: number, body: string) => () =>
	Promise.resolve(new Response(body, { status, headers: { "content-type": "application/json" } }))

const run = <A>(effect: Effect.Effect<A>, fetch: typeof globalThis.fetch) =>
	Effect.runPromise(effect.pipe(Effect.provideService(FetchHttpClient.Fetch, fetch)))

const refusals = [
	[400, "malformed"],
	[403, "forbidden-origin"],
	[404, "no-room"],
	[404, "not-found"],
	[409, "room-exists"],
	[409, "seat-taken"],
	[409, "started"],
	[409, "ambiguous-seat"],
	[503, "room-unavailable"],
] as const

describe("create and claim requests", () => {
	it("create posts to the rooms endpoint and returns the new code", async () => {
		const { sent, fetch } = server(reply(200, JSON.stringify({ code, seat: "A" })))
		const message = await run(CreateRoom({ origin }).effect, fetch)
		expect(message).toEqual(Message.CreatedRoom({ code }))
		expect(sent).toEqual([{ method: "POST", url: `${origin}/api/rooms`, body: "" }])
	})

	it("claim posts the named seat and returns the seat the room assigned", async () => {
		const { sent, fetch } = server(reply(200, JSON.stringify({ code, seat: "C" })))
		const message = await run(ClaimSeat({ origin, code, seat: "B" }).effect, fetch)
		expect(message).toEqual(Message.ClaimedSeat({ seat: "C" }))

		expect(sent).toEqual([
			{ method: "POST", url: `${origin}/api/rooms/${code}/seats`, body: '{"seat":"B"}' },
		])
	})

	it.each(refusals)("a %i %s refusal names its kind", async (status, kind) => {
		const { fetch } = server(reply(status, JSON.stringify({ kind })))
		expect(await run(CreateRoom({ origin }).effect, fetch)).toEqual(
			Message.FailedCreateRoom({ reason: kind }),
		)

		expect(await run(ClaimSeat({ origin, code, seat: "B" }).effect, fetch)).toEqual(
			Message.RefusedClaim({ seat: "B", reason: kind }),
		)
	})

	it.each([
		["an unreadable error page", reply(502, "<html>Bad gateway</html>")],
		["a success the page cannot read", reply(200, JSON.stringify({ code: "nope", seat: "A" }))],
		["a refusal under the wrong status", reply(500, JSON.stringify({ kind: "malformed" }))],
		["a refusal kind this page does not know", reply(409, JSON.stringify({ kind: "brand-new" }))],
	])("%s is an unexpected response", async (_, respond) => {
		const { fetch } = server(respond)
		expect(await run(CreateRoom({ origin }).effect, fetch)).toEqual(
			Message.FailedCreateRoom({ reason: "unexpected-response" }),
		)

		expect(await run(ClaimSeat({ origin, code, seat: "B" }).effect, fetch)).toEqual(
			Message.RefusedClaim({ seat: "B", reason: "unexpected-response" }),
		)
	})

	it("an unreachable server is a network failure", async () => {
		const { fetch } = server(() => Promise.reject(new TypeError("Failed to fetch")))
		expect(await run(CreateRoom({ origin }).effect, fetch)).toEqual(
			Message.FailedCreateRoom({ reason: "network" }),
		)

		expect(await run(ClaimSeat({ origin, code, seat: "B" }).effect, fetch)).toEqual(
			Message.RefusedClaim({ seat: "B", reason: "network" }),
		)
	})

	it("a server that never answers times out as a network failure", async () => {
		const { fetch } = server(() => new Promise(() => {}))

		const timedOut = <A>(effect: Effect.Effect<A>) =>
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(effect)
				yield* Effect.yieldNow
				yield* TestClock.adjust(requestTimeout)

				return yield* Fiber.join(fiber)
			}).pipe(Effect.provide(TestClock.layer()))

		expect(await run(timedOut(CreateRoom({ origin }).effect), fetch)).toEqual(
			Message.FailedCreateRoom({ reason: "network" }),
		)

		expect(await run(timedOut(ClaimSeat({ origin, code, seat: "B" }).effect), fetch)).toEqual(
			Message.RefusedClaim({ seat: "B", reason: "network" }),
		)
	})
})
