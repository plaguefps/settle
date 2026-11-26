import type * as Socket from "effect/socket/Socket"
// oxlint-disable effecttsgo/unstable-api-usage -- The tests drive Effect's Socket module, marked unstable in effect 4.1.4.
import { projectFor, startGame } from "@settle/game-engine"
import { ServerFrame, type View } from "@settle/protocol"
import { Array, Duration, Effect, Fiber, Option, Ref, Result, Schema, Stream } from "effect"
import { afterEach, describe, expect, it, vi } from "vite-plus/test"
import { initializeFixtureDeck } from "../../../../packages/game-engine/src/deck-fixture"
import { completedSetup } from "../../test/game-fixture"
import { Message } from "../message"
import { connect, isNewer, RoomSocket, sendMessage, sendOn, SocketRefused } from "./room"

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
		url: Option.none<string>(),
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

/**
 * `connect` dials through the browser's `WebSocket` constructor. Each `new
 * WebSocket(url)` takes the next of `fakes`, in order.
 */
const browserDials = (...fakes: ReadonlyArray<Fake>) => {
	let dialed = 0

	vi.stubGlobal(
		"WebSocket",
		class {
			constructor(url: string) {
				const fake = Option.getOrThrow(Array.get(fakes, dialed))
				dialed += 1
				fake.state.url = Option.some(url)

				// A constructor that returns an object makes `new` give that object.
				return fake.socket
			}
		},
	)
}

afterEach(() => {
	vi.unstubAllGlobals()
})

/** Polls `ready` until it holds, yielding between tries, as the socket's listeners attach asynchronously. */
const until = <R>(ready: Effect.Effect<boolean, never, R>) =>
	ready.pipe(
		Effect.flatMap(holds => (holds ? Effect.void : Effect.fail("not yet"))),
		Effect.retry({ times: 100 }),
		Effect.orDie,
	)

const url = "ws://room.test/socket"

/** Runs `connect` for `epoch` in the background over `fake`, waiting until it listens for the open. */
const connecting = (fake: Fake, epoch: number) =>
	Effect.gen(function* () {
		const fiber = yield* Effect.forkChild(Stream.runCollect(connect({ url, epoch })))
		yield* until(Effect.sync(fake.listening))

		return fiber
	})

/** The channel `RoomSocket` holds, if any. */
const held = Effect.flatMap(Effect.service(RoomSocket), ({ current }) => Ref.get(current))

/** Opens `fake` for `epoch` and waits until `RoomSocket` holds its channel. */
const connected = (fake: Fake, epoch: number) =>
	Effect.gen(function* () {
		const fiber = yield* connecting(fake, epoch)
		fake.open()
		yield* until(Effect.map(held, channel => Option.exists(channel, ({ epoch: e }) => e === epoch)))

		return fiber
	})

const run = <A, E>(effect: Effect.Effect<A, E, RoomSocket>) =>
	Effect.runPromise(effect.pipe(Effect.provide(RoomSocket.layer)))

describe("room socket", () => {
	it("keeps a view sent right after the upgrade, then reports the room's close unchanged", () =>
		run(
			Effect.gen(function* () {
				const fake = fakeSocket()
				browserDials(fake)
				const text = yield* Schema.encodeEffect(ServerFrame)(view(3))
				const fiber = yield* connecting(fake, 2)

				// The room writes before anything reads, then closes the room as unavailable.
				fake.open()
				fake.message(text)
				fake.closeFromRoom(1011, "room-unavailable")

				const messages = yield* Fiber.join(fiber)

				const after = yield* held

				expect(fake.state.url).toEqual(Option.some(url))
				expect(messages).toEqual([
					Message.OpenedSocket({ epoch: 2 }),
					Message.ReceivedFrame({ epoch: 2, message: view(3) }),
					Message.ClosedSocket({ epoch: 2, code: 1011, reason: "room-unavailable" }),
				])
				// The ended socket is no longer offered to a send.
				expect(after).toEqual(Option.none())
			}),
		))

	it("refuses a send once the socket has ended, before the connection lets it go", () =>
		run(
			Effect.gen(function* () {
				const fake = fakeSocket()
				browserDials(fake)
				const refusals = yield* Ref.make(Array.empty<unknown>())

				const fiber = yield* Effect.forkChild(
					connect({ url, epoch: 1 }).pipe(
						Stream.runForEach(message =>
							message._tag === "ClosedSocket"
								? sendMessage({ kind: "start", id: 1 }).pipe(
										Effect.flip,
										// At once: well before a write that cannot start would time out.
										Effect.timeout(Duration.millis(500)),
										Effect.orDie,
										Effect.flatMap(refused => Ref.update(refusals, all => [...all, refused])),
									)
								: Effect.void,
						),
					),
				)

				yield* until(Effect.sync(fake.listening))
				fake.open()
				fake.closeFromRoom(1000, "closed")
				yield* Fiber.join(fiber)

				const refused = yield* Ref.get(refusals)

				expect(refused).toEqual([SocketRefused.make({ epoch: 1 })])
				expect(fake.state.sent).toEqual([])
			}),
		))

	for (const [code, reason] of [
		[1000, "closed"],
		[1008, "no seat"],
		[1009, "frame too large"],
	] as const)
		it(`passes close ${code} through with its reason`, () =>
			run(
				Effect.gen(function* () {
					const fake = fakeSocket()
					browserDials(fake)
					const fiber = yield* connected(fake, 1)
					fake.closeFromRoom(code, reason)

					const messages = yield* Fiber.join(fiber)

					expect(messages).toEqual([
						Message.OpenedSocket({ epoch: 1 }),
						Message.ClosedSocket({ epoch: 1, code, reason }),
					])
				}),
			))

	it("reports a binary or undecodable frame as malformed, and a dropped socket as 1006", () =>
		run(
			Effect.gen(function* () {
				const fake = fakeSocket()
				browserDials(fake)
				const fiber = yield* connected(fake, 1)

				fake.message(new ArrayBuffer(4))
				fake.message('{"kind":"view","game":{}}')
				fake.fail()

				const messages = yield* Fiber.join(fiber)

				expect(messages).toEqual([
					Message.OpenedSocket({ epoch: 1 }),
					Message.ReceivedMalformedFrame({ epoch: 1 }),
					Message.ReceivedMalformedFrame({ epoch: 1 }),
					Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
				])
			}),
		))

	it("reports a refused upgrade with its own epoch", () =>
		run(
			Effect.gen(function* () {
				const fake = fakeSocket()
				browserDials(fake)
				const fiber = yield* connecting(fake, 7)

				// A browser reports a refused upgrade as an error, then an abnormal close.
				fake.fail()
				fake.closeFromRoom(1006, "")

				const messages = yield* Fiber.join(fiber)
				const after = yield* held

				expect(messages).toEqual([Message.FailedSocket({ epoch: 7 })])
				expect(after).toEqual(Option.none())
			}),
		))

	it(
		"sends on an open socket, refuses after it is released, and releases with 1000",
		() =>
			run(
				Effect.gen(function* () {
					const fake = fakeSocket()
					browserDials(fake)

					const before = yield* sendMessage({ kind: "start", id: 1 }).pipe(Effect.flip)

					expect(before).toEqual(SocketRefused.make({ epoch: -1 }))

					const fiber = yield* connected(fake, 1)
					const channel = yield* Effect.map(held, Option.getOrThrow)

					yield* sendMessage({ kind: "start", id: 2 })
					expect(fake.state.sent).toEqual(['{"kind":"start","id":2}'])

					// The model stopped asking for the socket, so the Subscription stops.
					yield* Fiber.interrupt(fiber)
					expect(fake.state.closedWith).toEqual(Option.some(1000))

					const released = yield* sendMessage({ kind: "start", id: 3 }).pipe(Effect.flip)

					expect(released).toEqual(SocketRefused.make({ epoch: -1 }))

					// A send that read the channel just before the release would wait for a socket
					// forever; it times out instead.
					const raced = yield* sendOn({ channel, message: { kind: "start", id: 4 } }).pipe(
						Effect.flip,
						Effect.timeout(Duration.seconds(5)),
					)

					expect(raced).toEqual(SocketRefused.make({ epoch: 1 }))
					expect(fake.state.sent).toHaveLength(1)
				}),
			),
		10_000,
	)
})

describe("room connections", () => {
	it("tags each socket's frames with its own epoch, and an older socket ending keeps the newer one", () =>
		run(
			Effect.gen(function* () {
				const older = fakeSocket()
				const newer = fakeSocket()
				browserDials(older, newer)
				const text = yield* Schema.encodeEffect(ServerFrame)(view(3))
				const first = yield* connected(older, 1)
				const second = yield* connected(newer, 2)

				older.message(text)
				older.closeFromRoom(1000, "closed")

				const fromOlder = yield* Fiber.join(first)

				expect(fromOlder).toEqual([
					Message.OpenedSocket({ epoch: 1 }),
					Message.ReceivedFrame({ epoch: 1, message: view(3) }),
					Message.ClosedSocket({ epoch: 1, code: 1000, reason: "closed" }),
				])
				const kept = yield* held

				expect(Option.map(kept, channel => channel.epoch)).toEqual(Option.some(2))

				yield* sendMessage({ kind: "start", id: 1 })
				expect(newer.state.sent).toEqual(['{"kind":"start","id":1}'])
				expect(older.state.sent).toEqual([])

				newer.message(text)
				newer.closeFromRoom(1000, "closed")

				const fromNewer = yield* Fiber.join(second)

				expect(fromNewer).toEqual([
					Message.OpenedSocket({ epoch: 2 }),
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
