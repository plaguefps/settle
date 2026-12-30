import { projectFor, startGame } from "@settle/game-engine"
import { standardColors, ServerFrame, type RoomSnapshot, standardSettings } from "@settle/protocol"
import { Array, Duration, Effect, Fiber, Layer, Option, Ref, Result, Schema, Stream } from "effect"
import * as Socket from "effect/socket/Socket"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "../../../../packages/game-engine/src/deck-fixture"
import { fakeSocket, type FakeSocket } from "../../test/fakes/fake-socket"
import { completedSetup } from "../../test/fixtures/game-fixture"
import { Message } from "../app/message"
import {
	connect,
	isNewer,
	RoomSocket,
	roomSocketLayer,
	sendMessage,
	sendOn,
	SocketRefused,
} from "./room"

// Abort the fixture if completed setup cannot start a game.
const game = startGame({ setup: completedSetup(3) }).pipe(Result.getOrThrow, initializeFixtureDeck)

const view = (version: number): RoomSnapshot => ({
	kind: "snapshot",
	clocks: [],
	absent: [],
	bots: [],
	profiles: [],
	colors: standardColors,
	settings: standardSettings,
	blocked: [],
	version,
	stage: {
		kind: "playing",
		viewer: "A",
		board: game.board,
		view: projectFor({ game, viewer: "A" }),
		action: Option.none(),
	},
})

/** Polls `ready` until it holds, yielding between tries, as the socket's listeners attach asynchronously. */
const until = <R>(ready: Effect.Effect<boolean, never, R>) =>
	ready.pipe(
		Effect.flatMap(holds => (holds ? Effect.void : Effect.fail("not yet"))),
		Effect.retry({ times: 100 }),
		Effect.orDie,
	)

const url = "ws://room.test/socket"

/** `connect` for `epoch`, whose one dial gives `fake`. */
const connectOver = (fake: FakeSocket, epoch: number) =>
	connect({ url, epoch }).pipe(
		Stream.provide(
			Layer.succeed(Socket.WebSocketConstructor, url => {
				fake.state.url = Option.some(url)

				return fake.socket
			}),
		),
	)

/** Runs `connect` for `epoch` in the background over `fake`, waiting until it listens for the open. */
const connecting = (fake: FakeSocket, epoch: number) =>
	Effect.gen(function* () {
		const fiber = yield* connectOver(fake, epoch).pipe(Stream.runCollect, Effect.forkChild)
		yield* until(Effect.sync(fake.listening))

		return fiber
	})

/** The channel `RoomSocket` holds, if any. */
const held = RoomSocket.pipe(
	Effect.service,
	Effect.flatMap(({ current }) => Ref.get(current)),
)

/** Opens `fake` for `epoch` and waits until `RoomSocket` holds its channel. */
const connected = (fake: FakeSocket, epoch: number) =>
	Effect.gen(function* () {
		const fiber = yield* connecting(fake, epoch)
		fake.open()
		yield* held.pipe(
			Effect.map(channel => Option.exists(channel, ({ epoch: e }) => e === epoch)),
			until,
		)

		return fiber
	})

const run = <A, E>(effect: Effect.Effect<A, E, RoomSocket>) =>
	Effect.runPromise(effect.pipe(Effect.provide(roomSocketLayer)))

describe("room socket", () => {
	it("keeps a view sent right after the upgrade, then reports the room's close unchanged", () =>
		run(
			Effect.gen(function* () {
				const fake = fakeSocket()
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
				const refusals = yield* Ref.make(Array.empty<unknown>())

				const fiber = yield* Effect.forkChild(
					connectOver(fake, 1).pipe(
						Stream.runForEach(message =>
							message._tag === "ClosedSocket"
								? sendMessage({ kind: "start", id: 1, settings: Option.none() }).pipe(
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
				const fiber = yield* connected(fake, 1)

				fake.message(new ArrayBuffer(4))
				fake.message('{"kind":"snapshot","game":{}}')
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

					const before = yield* sendMessage({ kind: "start", id: 1, settings: Option.none() }).pipe(
						Effect.flip,
					)

					expect(before).toEqual(SocketRefused.make({ epoch: -1 }))

					const fiber = yield* connected(fake, 1)
					const channel = yield* Effect.map(held, Option.getOrThrow)

					yield* sendMessage({ kind: "start", id: 2, settings: Option.none() })
					expect(fake.state.sent).toEqual(['{"kind":"start","id":2}'])

					// The model stopped asking for the socket, so the Subscription stops.
					yield* Fiber.interrupt(fiber)
					expect(fake.state.closedWith).toEqual(Option.some(1000))

					const released = yield* sendMessage({
						kind: "start",
						id: 3,
						settings: Option.none(),
					}).pipe(Effect.flip)

					expect(released).toEqual(SocketRefused.make({ epoch: -1 }))

					// A send that read the channel just before the release would wait for a socket
					// forever; it times out instead.
					const raced = yield* sendOn({
						channel,
						message: { kind: "start", id: 4, settings: Option.none() },
					}).pipe(Effect.flip, Effect.timeout(Duration.seconds(5)))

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

				yield* sendMessage({ kind: "start", id: 1, settings: Option.none() })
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
