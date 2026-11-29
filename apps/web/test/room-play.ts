import { Clipboard } from "@effect/platform-browser"
import { Html } from "@effect/ui/html"
import { HtmlPlay } from "@effect/ui/html/testing"
import { Locator, TestHost } from "@effect/ui/testing"
import { ServerFrame, type RoomCode, type ServerMessage } from "@settle/protocol"
import { Array, type Duration, Effect, Layer, Option, Schema, type Scope } from "effect"
import { FetchHttpClient } from "effect/http"
import * as Socket from "effect/socket/Socket"
import { TestClock } from "effect/testing"
import { describe, it } from "vite-plus/test"
import { App } from "../src/app/application"
import { server, type Sent } from "./fake-server"
import { fakeSocket, type FakeSocket } from "./fake-socket"
import { origin } from "./online-fixture"

/** Everything outside the page: what a tab reached for, and the answers it gets. */
export type ScriptedRoom = {
	/** The socket of dial `index`, counted from 0. Fails the test if the tab has not dialed it. */
	readonly dial: (index: number) => FakeSocket
	/** The URLs dialed, oldest first. */
	readonly dialed: () => ReadonlyArray<string>
	/** The HTTP requests sent, oldest first. Each takes the next of `replies`. */
	readonly requests: ReadonlyArray<Sent>
	readonly replies: Array<Effect.Effect<Response>>
	/** The ids of the rendered elements the page focused, oldest first. */
	readonly focused: ReadonlyArray<string>
}

const isIdentified = Schema.is(Schema.Struct({ attrs: Schema.Struct({ id: Schema.String }) }))

const unused = () => {
	// The page only focuses. Another host call is one no Play has scripted.
	throw new Error("The Play's host only records focus")
}

const scripted = (flush: TestHost.Flush) => {
	const sockets: Array<FakeSocket> = []
	const replies: Array<Effect.Effect<Response>> = []
	const focused: Array<string> = []

	const { sent, fetch } = server(
		Effect.suspend(() =>
			Option.getOrElse(Option.fromUndefinedOr(replies.shift()), () =>
				Effect.die("The test scripted no reply"),
			),
		),
	)

	const platform = Layer.mergeAll(
		FetchHttpClient.layer.pipe(Layer.provideMerge(Layer.succeed(FetchHttpClient.Fetch, fetch))),
		Clipboard.layer,
		Layer.succeed(Html.Host, {
			focus: element => {
				focused.push(isIdentified(element) ? element.attrs.id : "an element without an id")
			},
			blur: unused,
			scrollIntoView: unused,
			measure: unused,
			select: unused,
			requestSubmit: unused,
			showPicker: unused,
		}),
		Layer.succeed(Socket.WebSocketConstructor, url => {
			const fake = fakeSocket()
			fake.state.url = Option.some(url)
			sockets.push(fake)

			return fake.socket
		}),
	)

	const room: ScriptedRoom = {
		dial: index =>
			Option.getOrThrowWith(
				Array.get(sockets, index),
				() => new Error(`No dial ${index}: the tab has dialed ${sockets.length} times`),
			),
		dialed: () => Array.flatMap(sockets, ({ state }) => Option.toArray(state.url)),
		requests: sent,
		replies,
		focused,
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
export const openTab = (code: Option.Option<RoomCode>) => HtmlPlay.make(App, { origin, code })

/** Runs `act` outside the page, such as a socket event, and everything it causes inside. */
export const happens = (act: () => void) => Effect.sync(act).pipe(Effect.andThen(TestHost.settle))

/** The room sends `messages` on `socket`, in order. */
export const says = (socket: FakeSocket, ...messages: ReadonlyArray<ServerMessage>) =>
	Effect.forEach(messages, message => Schema.encodeEffect(ServerFrame)(message)).pipe(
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

export const byId = (id: string) => Locator.attr("id", id)

type Services = Layer.Success<ReturnType<typeof scripted>["layer"]>

type Scenario<E> = (room: ScriptedRoom) => Effect.Effect<void, E, Services | Scope.Scope>

/** Runs `scenario` against its own scripted room, with renders flushed by `flush`. */
const runPlay = <E>(scenario: Scenario<E>, flush: TestHost.Flush) =>
	Effect.suspend(() => {
		const { room, layer } = scripted(flush)

		return scenario(room).pipe(Effect.scoped, Effect.provide(layer))
	}).pipe(Effect.runPromise)

/** A browser renders between whatever work arrives, so each scenario runs under every one. */
const flushes: ReadonlyArray<readonly [string, TestHost.Flush]> = [
	["in turn", "queued"],
	["first", "first"],
	["last", "last"],
	["at seed 1", { seed: 1 }],
	["at seed 2", { seed: 2 }],
]

/** One test per render flush. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- called as `describe` is.
export const play = <E>(name: string, scenario: Scenario<E>) =>
	describe(name, () => {
		it.each(flushes)("rendering %s", (_, flush) => runPlay(scenario, flush))
	})
