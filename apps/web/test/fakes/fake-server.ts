import { Effect } from "effect"

export interface Sent {
	readonly method: string
	readonly url: string
	readonly body: string
}

/** A fetch that records each request and answers with `respond`. */
export const server = (respond: Effect.Effect<Response>) => {
	const sent: Array<Sent> = []

	const fetch: typeof globalThis.fetch = (input, init) =>
		Effect.runPromise(
			Effect.gen(function* () {
				const request = new Request(input, init)
				const body = yield* Effect.promise(() => request.text())
				sent.push({ method: request.method, url: request.url, body })

				return yield* respond
			}),
		)

	return { sent, fetch }
}

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a fixture, called with both arguments.
export const reply = (status: number, body: string) =>
	Effect.sync(() => new Response(body, { status, headers: { "content-type": "application/json" } }))
