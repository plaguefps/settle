import { projectFor, startGame } from "@settle/game-engine"
import { ServerFrame, type View } from "@settle/protocol"
import { type Cause, Effect, Option, Queue, Ref, Result, Schema, Stream } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "../../../../packages/game-engine/src/deck-fixture"
import { completedSetup } from "../../test/game-fixture"
import { Message } from "../main"
import { framesFrom, isNewer, SocketRefused, type Inbound, type RoomChannel } from "./room"

// Abort the fixture if completed setup cannot start a game.
const game = initializeFixtureDeck(Result.getOrThrow(startGame({ setup: completedSetup(3) })))

const view = (version: number): View => ({
	kind: "view",
	version,
	view: {
		kind: "playing",
		viewer: "A",
		board: game.board,
		view: projectFor({ game, viewer: "A" }),
	},
})

describe("room frames", () => {
	it("waits for the socket acquired for its epoch before reading frames", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const text = yield* Schema.encodeEffect(ServerFrame)(view(3))
				const attempts = yield* Ref.make(0)
				const inbox = yield* Queue.unbounded<Inbound, Cause.Done>()
				Queue.offerUnsafe(inbox, { kind: "frame", text })
				Queue.offerUnsafe(inbox, { kind: "closed", code: 1006, reason: "" })
				Queue.endUnsafe(inbox)

				// Not acquired twice, then an older epoch's socket, then this epoch's socket.
				const get = Ref.updateAndGet(attempts, n => n + 1).pipe(
					Effect.flatMap(n =>
						n <= 2
							? Effect.fail(SocketRefused.make({ epoch: 0 }))
							: Effect.succeed<RoomChannel>({
									epoch: n === 3 ? 1 : 2,
									inbox,
									// SAFETY: framesFrom reads only epoch and inbox; it never touches the socket.
									socket: {} as WebSocket,
								}),
					),
				)

				const messages = yield* Stream.runCollect(framesFrom({ get, epoch: 2 }))
				const tries = yield* Ref.get(attempts)

				expect(tries).toBe(4)
				expect(messages).toEqual([
					Message.ReceivedFrame({ epoch: 2, message: view(3) }),
					Message.ClosedSocket({ epoch: 2, code: 1006, reason: "" }),
				])
			}),
		))

	it("reports an undecodable frame without passing it on", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const inbox = yield* Queue.unbounded<Inbound, Cause.Done>()
				Queue.offerUnsafe(inbox, { kind: "frame", text: '{"kind":"view","game":{}}' })
				Queue.endUnsafe(inbox)

				// SAFETY: framesFrom reads only epoch and inbox; it never touches the socket.
				const socket = {} as WebSocket

				const messages = yield* Stream.runCollect(
					framesFrom({ get: Effect.succeed<RoomChannel>({ epoch: 1, inbox, socket }), epoch: 1 }),
				)

				expect(messages).toEqual([Message.ReceivedMalformedFrame({ epoch: 1 })])
			}),
		))
})

describe("view order", () => {
	it("takes only a strictly newer view", () => {
		expect(isNewer({ held: Option.none(), incoming: view(1) })).toBe(true)
		expect(isNewer({ held: Option.some(view(2)), incoming: view(3) })).toBe(true)
		expect(isNewer({ held: Option.some(view(3)), incoming: view(3) })).toBe(false)
		expect(isNewer({ held: Option.some(view(3)), incoming: view(2) })).toBe(false)
	})
})
