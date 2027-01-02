import { ServerFrame, type RoomCode, type ServerMessage } from "@settle/protocol"
import { Array, type Duration, Effect, Layer, Option, Schema, type Scope } from "effect"
import { TestClock } from "effect/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { App } from "../../src/app/application"
import { type AudioEvent } from "../../src/audio/player"
import { standardSound } from "../../src/audio/settings"
import { type ScaleChoice, standardScale } from "../../src/display/settings"
import { reply, server, type Sent } from "../fakes/fake-server"
import { fakeSocket, type FakeSocket } from "../fakes/fake-socket"
import { origin } from "../fixtures/room-fixture"
import { browser, everyFlush, flushes, happens } from "./play"

export { byId, happens } from "./play"

/** Everything outside the page: what a tab reached for, and the answers it gets. */
export type ScriptedRoom = {
	/** The socket of dial `index`, counted from 0. Fails the test if the tab has not dialed it. */
	readonly dial: (index: number) => FakeSocket
	/** The URLs dialed, oldest first. */
	readonly dialed: () => ReadonlyArray<string>
	/** The HTTP requests sent, oldest first. Each takes the next of `replies`. */
	readonly requests: ReadonlyArray<Sent>
	readonly replies: Array<Effect.Effect<Response>>
	/** The answers to who is signed in, asked for apart from `requests`. The last one stands. */
	readonly accounts: Array<Effect.Effect<Response>>
	/** The ids of the rendered elements the page focused, oldest first. */
	readonly focused: ReadonlyArray<string>
	/** The audio events played and stopped, and the volumes set, by the page, oldest first. */
	readonly sounds: ReadonlyArray<AudioEvent>
	/** The sizes of the interface the page set, oldest first. */
	readonly scales: ReadonlyArray<ScaleChoice>
}

const scripted = (flush: TestHost.Flush) => {
	const sockets: Array<FakeSocket> = []
	const replies: Array<Effect.Effect<Response>> = []
	const focused: Array<string> = []
	const sounds: Array<AudioEvent> = []
	const scales: Array<ScaleChoice> = []

	const { sent, fetch } = server(
		Effect.suspend(() =>
			Option.getOrElse(Option.fromUndefinedOr(replies.shift()), () =>
				Effect.die("The test scripted no reply"),
			),
		),
	)

	const accounts = [reply(200, '{"account":null,"providers":[]}')]

	const whoami = server(
		Effect.suspend(() =>
			accounts.length > 1
				? Array.getUnsafe(accounts.splice(0, 1), 0)
				: Array.getUnsafe(accounts, 0),
		),
	)

	const platform = browser({
		fetch: (input, init) =>
			(new URL(input instanceof Request ? input.url : input).pathname === "/api/account"
				? whoami.fetch
				: fetch)(input, init),
		dial: url => {
			const fake = fakeSocket()
			fake.state.url = Option.some(url)
			sockets.push(fake)

			return fake.socket
		},
		focused,
		sounds,
		scales,
	})

	const room: ScriptedRoom = {
		dial: index =>
			Option.getOrThrowWith(
				Array.get(sockets, index),
				() => new Error(`No dial ${index}: the tab has dialed ${sockets.length} times`),
			),
		dialed: () => Array.flatMap(sockets, ({ state }) => Option.toArray(state.url)),
		requests: sent,
		replies,
		accounts,
		focused,
		sounds,
		scales,
	}

	return {
		room,
		// The host goes beneath the rest, so their fibers run on its scheduler.
		layer: platform.pipe(
			Layer.provideMerge(TestHost.layer({ flush })),
			Layer.provideMerge(TestClock.layer()),
		),
	}
}

/** Mounts the real app, as a tab at `/` or at a room's invite link. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a fixture, called with both arguments.
export const openTab = (
	code: Option.Option<RoomCode>,
	signInError = Option.none<string>(),
	sound = standardSound,
) => HtmlPlay.make(App, { origin, code, sound, scale: standardScale, signInError })

/** The room sends `messages` on `socket`, in order. */
export const says = (socket: FakeSocket, ...messages: ReadonlyArray<ServerMessage>) =>
	Effect.forEach(messages, message => Schema.encodeEffect(ServerFrame)(message), {
		concurrency: 1,
	}).pipe(
		Effect.orDie,
		Effect.flatMap(frames => happens(() => Array.forEach(frames, frame => socket.message(frame)))),
	)

/** The room accepts the upgrade and sends `messages`. */
export const opens = (socket: FakeSocket, ...messages: ReadonlyArray<ServerMessage>) =>
	happens(socket.open).pipe(Effect.andThen(says(socket, ...messages)))

/** The network drops an open `socket`. */
export const drops = (socket: FakeSocket) => happens(() => socket.closeFromRoom(1006, ""))

/** The upgrade on `socket` fails, as a browser reports it. */
export const refuses = (socket: FakeSocket) =>
	happens(() => {
		socket.fail()
		socket.closeFromRoom(1006, "")
	})

/** Lets `duration` pass on the clock, with everything it wakes. */
export const passes = (duration: Duration.Input) =>
	TestClock.adjust(duration).pipe(Effect.andThen(TestHost.settle))

type Services = Layer.Success<ReturnType<typeof scripted>["layer"]>

type Scenario<E> = (room: ScriptedRoom) => Effect.Effect<void, E, Services | Scope.Scope>

/** Runs `scenario` against its own scripted room, with renders flushed by `flush`. */
const runPlay = <E>(scenario: Scenario<E>, flush: TestHost.Flush) =>
	Effect.suspend(() => {
		const { room, layer } = scripted(flush)

		return scenario(room).pipe(Effect.scoped, Effect.provide(layer))
	}).pipe(Effect.runPromise)

/** One test per render flush. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- called as `describe` is.
export const play = <E>(name: string, scenario: Scenario<E>) =>
	everyFlush({ name, flushes, run: flush => runPlay(scenario, flush) })
