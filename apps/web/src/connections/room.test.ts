// oxlint-disable effecttsgo/unstable-api-usage -- The tests drive Effect's Socket module, marked unstable in effect 4.1.4.
import { projectFor, startGame } from "@settle/game-engine"
import { ServerFrame, type View } from "@settle/protocol"
import { Array, Duration, Effect, Fiber, Layer, Option, Ref, Result, Schema, Stream } from "effect"
import * as Socket from "effect/socket/Socket"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "../../../../packages/game-engine/src/deck-fixture"
import { completedSetup } from "../../test/game-fixture"
import { Message } from "../message"
import {
	closeChannel,
	framesFrom,
	isNewer,
	openChannel,
	sendOn,
	SocketRefused,
	type RoomChannel,
} from "./room"

// Abort the fixture if completed setup cannot start a game.
const game = initializeFixtureDeck(Result.getOrThrow(startGame({ setup: completedSetup(3) })))

const view = (version: number): View => ({
	kind: "view",
	clocks: [],
	absent: [],
	version,
	view: {
		kind: "playing",
		viewer: "A",
		board: game.board,
		view: projectFor({ game, viewer: "A" }),
		action: Option.none(),
	},
})

type Listener = (event: Socket.WebSocketEvent) => void

type EventName = "open" | "message" | "error" | "close"

/** A scripted browser WebSocket. The test plays the room's side of the connection. */
const fakeSocket = () => {
	const listeners: Record<EventName, Array<Listener>> = {
		open: [],
		message: [],
		error: [],
		close: [],
	}

	const state = {
		readyState: 0,
		sent: Array.empty<unknown>(),
		closedWith: Option.none<number>(),
	}

	const emit = (type: EventName, event: Socket.WebSocketEvent) => {
		for (const listener of listeners[type]) listener(event)
	}

	const socket: Socket.WebSocketLike = {
		get readyState() {
			return state.readyState
		},
		addEventListener: (type, listener) => {
			listeners[type].push(listener)
		},
		removeEventListener: (type, listener) => {
			listeners[type] = Array.filter(listeners[type], other => other !== listener)
		},
		close: code => {
			state.closedWith = Option.some(code ?? 1005)
			state.readyState = 3
		},
		send: data => {
			state.sent.push(data)
		},
	}

	return {
		socket,
		state,
		listening: () => listeners.open.length > 0,
		open: () => {
			state.readyState = 1
			emit("open", {})
		},
		message: (data: string | ArrayBuffer) => emit("message", { data }),
		fail: () => emit("error", { type: "error" }),
		closeFromRoom: (code: number, reason: string) => {
			state.readyState = 3
			emit("close", { code, reason })
		},
	}
}

type Fake = ReturnType<typeof fakeSocket>

const constructing = (fake: Fake) => Layer.succeed(Socket.WebSocketConstructor)(() => fake.socket)

/** Starts acquiring a channel for `epoch` over `fake`, and waits until it listens for the open. */
const opening = (fake: Fake, epoch: number) =>
	Effect.gen(function* () {
		const fiber = yield* Effect.forkChild(
			openChannel({ url: "ws://room.test/socket", epoch }).pipe(Effect.provide(constructing(fake))),
		)

		yield* Effect.suspend(() => (fake.listening() ? Effect.void : Effect.fail("not yet"))).pipe(
			Effect.retry({ times: 100 }),
			Effect.orDie,
		)

		return fiber
	})

const opened = (fake: Fake, epoch: number) =>
	Effect.gen(function* () {
		const fiber = yield* opening(fake, epoch)
		fake.open()

		return yield* Fiber.join(fiber)
	})

describe("room socket", () => {
	it("keeps a view sent right after the upgrade, then reports the room's close unchanged", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fake = fakeSocket()
				const text = yield* Schema.encodeEffect(ServerFrame)(view(3))
				const channel = yield* opened(fake, 2)

				// The room writes before anything reads, then closes the room as unavailable.
				fake.message(text)
				fake.closeFromRoom(1011, "room-unavailable")

				const messages = yield* Stream.runCollect(
					framesFrom({ get: Effect.succeed(channel), epoch: 2 }),
				)

				const alive = yield* Ref.get(channel.alive)

				expect(messages).toEqual([
					Message.ReceivedFrame({ epoch: 2, message: view(3) }),
					Message.ClosedSocket({ epoch: 2, code: 1011, reason: "room-unavailable" }),
				])
				expect(alive).toBe(false)
			}),
		))

	for (const [code, reason] of [
		[1000, "closed"],
		[1008, "no seat"],
		[1009, "frame too large"],
	] as const)
		it(`passes close ${code} through with its reason`, () =>
			Effect.runPromise(
				Effect.gen(function* () {
					const fake = fakeSocket()
					const channel = yield* opened(fake, 1)
					fake.closeFromRoom(code, reason)

					const messages = yield* Stream.runCollect(
						framesFrom({ get: Effect.succeed(channel), epoch: 1 }),
					)

					expect(messages).toEqual([Message.ClosedSocket({ epoch: 1, code, reason })])
				}),
			))

	it("reports a binary or undecodable frame as malformed, and a dropped socket as 1006", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fake = fakeSocket()
				const channel = yield* opened(fake, 1)

				fake.message(new ArrayBuffer(4))
				fake.message('{"kind":"view","game":{}}')
				fake.fail()

				const messages = yield* Stream.runCollect(
					framesFrom({ get: Effect.succeed(channel), epoch: 1 }),
				)

				expect(messages).toEqual([
					Message.ReceivedMalformedFrame({ epoch: 1 }),
					Message.ReceivedMalformedFrame({ epoch: 1 }),
					Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
				])
			}),
		))

	it("fails a refused upgrade with its own epoch", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const fake = fakeSocket()
				const fiber = yield* opening(fake, 7)

				// A browser reports a refused upgrade as an error, then an abnormal close.
				fake.fail()
				fake.closeFromRoom(1006, "")

				const refused = yield* Fiber.join(fiber).pipe(Effect.flip)

				expect(refused).toEqual(SocketRefused.make({ epoch: 7 }))
			}),
		))

	it(
		"sends on an open socket, refuses after it ends or is released, and releases with 1000",
		() =>
			Effect.runPromise(
				Effect.gen(function* () {
					const fake = fakeSocket()
					const channel = yield* opened(fake, 1)

					yield* sendOn({ channel, message: { kind: "start", id: 1 } })
					expect(fake.state.sent).toEqual(['{"kind":"start","id":1}'])

					// Once the frames stream has seen the end, a send is refused at once.
					yield* Ref.set(channel.alive, false)

					const ended = yield* sendOn({ channel, message: { kind: "start", id: 2 } }).pipe(
						Effect.flip,
					)

					expect(ended).toEqual(SocketRefused.make({ epoch: 1 }))

					// After release the writer would wait for a socket forever; the send times out instead.
					yield* Ref.set(channel.alive, true)
					yield* closeChannel(channel)
					expect(fake.state.closedWith).toEqual(Option.some(1000))

					const released = yield* sendOn({ channel, message: { kind: "start", id: 3 } }).pipe(
						Effect.flip,
						Effect.timeout(Duration.seconds(5)),
					)

					expect(released).toEqual(SocketRefused.make({ epoch: 1 }))
					expect(fake.state.sent).toHaveLength(1)
				}),
			),
		10_000,
	)
})

describe("room frames", () => {
	it("waits for the socket acquired for its epoch before reading frames", () =>
		Effect.runPromise(
			Effect.gen(function* () {
				const older = yield* opened(fakeSocket(), 1)
				const fake = fakeSocket()
				const current = yield* opened(fake, 2)
				const text = yield* Schema.encodeEffect(ServerFrame)(view(3))
				fake.message(text)
				fake.closeFromRoom(1000, "closed")

				const attempts = yield* Ref.make(0)

				// Not acquired twice, then an older epoch's socket, then this epoch's socket.
				const get = Ref.updateAndGet(attempts, n => n + 1).pipe(
					Effect.flatMap(n =>
						n <= 2
							? Effect.fail(SocketRefused.make({ epoch: 0 }))
							: Effect.succeed<RoomChannel>(n === 3 ? older : current),
					),
				)

				const messages = yield* Stream.runCollect(framesFrom({ get, epoch: 2 }))
				const tries = yield* Ref.get(attempts)

				expect(tries).toBe(4)
				expect(messages).toEqual([
					Message.ReceivedFrame({ epoch: 2, message: view(3) }),
					Message.ClosedSocket({ epoch: 2, code: 1000, reason: "closed" }),
				])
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
