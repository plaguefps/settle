import { Effect, Fiber, Layer } from "effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import { TestClock } from "effect/testing"
import { describe, expect, it } from "vite-plus/test"
import { reply, server } from "../../test/fake-server"
import { Message } from "./message"
import {
	ClaimSeat,
	claimSeatLayer,
	CreateRoom,
	createRoomLayer,
	ProbeSeat,
	probeSeatLayer,
	requestTimeout,
} from "./root"

const origin = "http://localhost:5199"

const code = "abcdefghijklmnopqrstuvwxyz"

/** A fetch that rejects, as a browser does when the server cannot be reached. */
const unreachable = Effect.die("Failed to fetch")

/** The three Commands' implementations over effect/http's fetch client, as the entry point provides them. */
const rooms = Layer.mergeAll(createRoomLayer, claimSeatLayer, probeSeatLayer).pipe(
	Layer.provide(FetchHttpClient.layer),
)

const run = <A>(
	effect: Effect.Effect<A, never, CreateRoom | ClaimSeat | ProbeSeat>,
	fetch: typeof globalThis.fetch,
) =>
	Effect.runPromise(
		effect.pipe(Effect.provide(rooms), Effect.provideService(FetchHttpClient.Fetch, fetch)),
	)

/** Every command against one server, with the Messages each produced. */
const every = (fetch: typeof globalThis.fetch) =>
	Promise.all([
		run(CreateRoom.make({ origin }).effect, fetch),
		run(ClaimSeat.make({ origin, code, seat: "B" }).effect, fetch),
		run(ProbeSeat.make({ origin, code, seat: "B" }).effect, fetch),
	])

const failedWith = (reason: string) => [
	Message.FailedCreateRoom({ reason }),
	Message.RefusedClaim({ reason }),
	Message.RefusedProbe({ reason }),
]

const refusals = [
	[400, "malformed"],
	[403, "forbidden-origin"],
	[404, "no-room"],
	[404, "not-found"],
	[409, "room-exists"],
	[409, "seat-taken"],
	[409, "started"],
	[409, "bot-turn"],
	[409, "no-seat"],
	[409, "ambiguous-seat"],
	[503, "room-unavailable"],
] as const

describe("create and claim requests", () => {
	it("create posts to the rooms endpoint and returns the new code", () => {
		const { sent, fetch } = server(reply(200, `{"code":"${code}","seat":"A"}`))

		return run(CreateRoom.make({ origin }).effect, fetch).then(message => {
			expect(message).toEqual(Message.CreatedRoom({ code }))
			expect(sent).toEqual([{ method: "POST", url: `${origin}/api/rooms`, body: "" }])
		})
	})

	it("claim posts the named seat and returns the seat the room assigned", () => {
		const { sent, fetch } = server(reply(200, `{"code":"${code}","seat":"C"}`))

		return run(ClaimSeat.make({ origin, code, seat: "B" }).effect, fetch).then(message => {
			expect(message).toEqual(Message.ClaimedSeat({ seat: "C" }))

			expect(sent).toEqual([
				{
					method: "POST",
					url: `${origin}/api/rooms/${code}/seats`,
					body: '{"seat":"B","heldOnly":false}',
				},
			])
		})
	})

	it("a probe asks only for a seat this browser holds, and returns the one the room names", () => {
		const { sent, fetch } = server(reply(200, `{"code":"${code}","seat":"C"}`))

		return run(ProbeSeat.make({ origin, code, seat: "A" }).effect, fetch).then(message => {
			expect(message).toEqual(Message.ProbedSeat({ seat: "C" }))

			expect(sent).toEqual([
				{
					method: "POST",
					url: `${origin}/api/rooms/${code}/seats`,
					body: '{"seat":"A","heldOnly":true}',
				},
			])
		})
	})

	it.each(refusals)("a %i %s refusal names its kind", (status, kind) =>
		every(server(reply(status, `{"kind":"${kind}"}`)).fetch).then(messages =>
			expect(messages).toEqual(failedWith(kind)),
		),
	)

	// Before the typed client, the last three passed the body's kind through. Client and
	// server ship together, so these only happen across a version skew.
	it.each([
		["an unreadable error page", reply(502, "<html>Bad gateway</html>")],
		["a success the page cannot read", reply(200, '{"code":"nope","seat":"A"}')],
		["a refusal under an undeclared status", reply(500, '{"kind":"malformed"}')],
		["a refusal kind this page does not know", reply(409, '{"kind":"brand-new"}')],
		["a known kind under a status not declared for it", reply(409, '{"kind":"no-room"}')],
	])("%s is an unexpected response", (_, respond) =>
		every(server(respond).fetch).then(messages =>
			expect(messages).toEqual(failedWith("unexpected-response")),
		),
	)

	it("an unreachable server is a network failure", () =>
		every(server(unreachable).fetch).then(messages =>
			expect(messages).toEqual(failedWith("network")),
		))

	it("a server that never answers times out as a network failure", () => {
		const { fetch } = server(Effect.never)

		const timedOut = <A, R>(effect: Effect.Effect<A, never, R>) =>
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(effect)
				yield* Effect.yieldNow
				yield* TestClock.adjust(requestTimeout)

				return yield* Fiber.join(fiber)
			}).pipe(Effect.provide(TestClock.layer()))

		return Promise.all([
			run(timedOut(CreateRoom.make({ origin }).effect), fetch),
			run(timedOut(ClaimSeat.make({ origin, code, seat: "B" }).effect), fetch),
			run(timedOut(ProbeSeat.make({ origin, code, seat: "B" }).effect), fetch),
		]).then(messages => expect(messages).toEqual(failedWith("network")))
	})
})
