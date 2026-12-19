import type { SeatId } from "@settle/game-engine"
import { type RoomCode, roomPaths } from "@settle/protocol"
import { inProcessRoom, type PageEnd, upgraded } from "@settle/server/test/in-process"
import { App, codeOf } from "@settle/web/src/app/application"
import site from "@settle/web/src/worker"
import { fakeSocket, type FakeSocket } from "@settle/web/test/fake-socket"
import { browser, byId, everyFlush, flushes } from "@settle/web/test/play"
import {
	Array,
	Clock,
	Duration,
	Effect,
	FiberSet,
	Layer,
	Option,
	Predicate,
	References,
	type Scope,
	String as Str,
} from "effect"
import { Cookies } from "effect/http"
import { TestClock } from "effect/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, vi } from "vite-plus/test"

const origin = "https://settle.test"

/** One socket a tab dialed, and what became of it. */
type Dial = {
	readonly url: string
	readonly socket: FakeSocket
	/** The frames the room sent on it. */
	readonly frames: Array<string>
	readonly ends: { page: Option.Option<PageEnd>; closed: Option.Option<number> }
}

/** The refusal a browser reports for an upgrade that fails: it never says why. */
const refuse = (socket: FakeSocket) => {
	socket.fail()
	socket.closeFromRoom(1006, "")
}

/** One room, and the network every browser reaches it over. */
const openTable = Effect.gen(function* () {
	const room = yield* inProcessRoom
	const background = yield* FiberSet.make<unknown, never>()
	const run = yield* FiberSet.runtime(background)()
	const runPromise = yield* FiberSet.runtimePromise(background)()
	/** The addresses pages put in their address bars. */
	const addresses: Array<string> = []

	// `inProcessRoom` takes every stub down.
	yield* Effect.sync(() =>
		vi.stubGlobal("window", {
			history: {
				state: {},
				replaceState: (_state: History["state"], _title: string, url: string) => {
					addresses.push(url)
				},
			},
		}),
	)

	const env = {
		ASSETS: { fetch: () => Promise.reject(new Error("The plays load no assets")) },
		BACKEND: { fetch: room.fetch },
	}

	/** A browser of its own, with its own cookies, that opens the page at `path`. */
	const open = (path: string) =>
		Effect.gen(function* () {
			const dials: Array<Dial> = []
			let jar: ReadonlyArray<Cookies.Cookie> = []
			let failing = false

			/** Sends `request` as this browser does, with its origin and its cookies, and keeps what it sets. */
			const browse = (request: Request) =>
				Effect.gen(function* () {
					const now = yield* Clock.currentTimeMillis
					const headers = new Headers(request.headers)
					const cookie = Cookies.toRequestCookieHeader(jar, request.url, now)

					headers.set("origin", origin)
					headers.set("host", new URL(origin).host)
					Option.map(Option.fromUndefinedOr(cookie), held => headers.set("cookie", held))

					const response = yield* Effect.promise(() =>
						site.fetch(new Request(request, { headers }), env),
					)

					jar = Cookies.mergeIntoArray(
						jar,
						request.url,
						Cookies.fromSetCookie(response.headers.getSetCookie()),
						now,
					)

					return response
				})

			const connect = ({ url, socket, frames, ends }: Dial) =>
				Effect.gen(function* () {
					// The page has the socket before anything happens on it.
					yield* Effect.yieldNow

					if (failing) {
						failing = false

						return refuse(socket)
					}

					const response = yield* browse(
						new Request(Str.replace(/^ws/, "http")(url), { headers: { upgrade: "websocket" } }),
					)

					ends.page = upgraded(response)

					Option.match(ends.page, {
						onNone: () => refuse(socket),
						onSome: end => {
							socket.open()
							end.connect({
								message: text => {
									frames.push(text)
									socket.message(text)
								},
								closeFromRoom: (code, reason) => {
									ends.closed = Option.some(code)
									socket.closeFromRoom(code, reason)
								},
							})
						},
					})
				})

			const dial = (url: string) => {
				const ends: Dial["ends"] = { page: Option.none(), closed: Option.none() }

				const socket = fakeSocket({
					sent: frame => {
						if (!Predicate.isString(frame)) throw new Error("The page sends only text")
						Option.map(ends.page, end => end.send(frame))
					},
					closed: () => {
						Option.map(ends.page, end => end.close())
					},
				})

				const dialed: Dial = { url, socket, frames: [], ends }
				dials.push(dialed)
				run(connect(dialed))

				return socket.socket
			}

			const page = yield* HtmlPlay.make(App, { origin, code: codeOf(path) }).pipe(
				Effect.provide(
					browser({
						fetch: (input, init) => runPromise(browse(new Request(input, init))),
						dial,
						focused: [],
					}),
				),
			)

			return {
				page,
				dials,
				/** The next dial fails before it reaches the room. */
				failNextDial: () => {
					failing = true
				},
			}
		})

	return { room, background, addresses, open }
})

export type Table = Effect.Success<typeof openTable>

export type Tab = Effect.Success<ReturnType<Table["open"]>>

/**
 * Lets `duration` pass for every tab and the room. The room wakes at each alarm it set on the way,
 * at that time, as workerd wakes it.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its table as every step is.
export const passes = ({ room }: Table, duration: Duration.Input) =>
	Effect.gen(function* () {
		const start = yield* Clock.currentTimeMillis
		const end = start + Duration.toMillis(duration)

		for (;;) {
			const due = Option.filter(room.alarm(), at => at <= end)

			if (Option.isNone(due)) break
			const now = yield* Clock.currentTimeMillis

			yield* TestClock.setTime(Math.max(due.value, now))
			yield* TestHost.settle

			// A tab's own timer may have made the room move its alarm just now.
			if (Option.contains(room.alarm(), due.value)) yield* room.wake
			yield* TestHost.settle
		}

		yield* TestClock.setTime(end)
		yield* TestHost.settle
	})

/** The network drops `tab`'s socket. */
export const drops = (tab: Tab) =>
	Effect.gen(function* () {
		const { socket, ends } = yield* Effect.fromOption(Array.last(tab.dials))

		Option.map(ends.page, end => end.close())
		socket.closeFromRoom(1006, "")
		yield* TestHost.settle
	})

/** The path of the room's invite link. */
const invitePath = ({ addresses }: Table) => Option.getOrThrow(Array.last(addresses))

const roomUrl = (path: (code: RoomCode) => string) => (table: Table) =>
	`${Str.replace(/^http/, "ws")(origin)}${path(Option.getOrThrow(codeOf(invitePath(table))))}`

/** The room's socket URL, as a tab dials it on its own. */
export const plain = roomUrl(roomPaths.socket)

/** The room's socket URL with the join marker, as a tab dials it for its player. */
export const marked = roomUrl(roomPaths.join)

/** The URLs `tab` dialed, oldest first. */
export const dialed = (tab: Tab) => Array.map(tab.dials, ({ url }) => url)

/** The codes the room closed `tab`'s sockets with, by dial. */
export const closed = (tab: Tab) => Array.map(tab.dials, ({ ends }) => ends.closed)

/** Every frame the room sent `tab`, oldest first, as it crossed the network. */
export const received = (tab: Tab) => Array.flatMap(tab.dials, ({ frames }) => frames)

/** The last view each of `tabs` took is the one the room holds. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its table as every step is.
export const expectConverged = ({ room }: Table, tabs: ReadonlyArray<Tab>) =>
	Effect.gen(function* () {
		yield* TestHost.settle

		const read = yield* room.stored

		if (read.kind !== "ready") return expect.unreachable("The room stored nothing")

		const held = Array.map(tabs, ({ page }) =>
			Option.fromUndefinedOr(page.root.model()).pipe(
				Option.flatMap(model => model.held),
				Option.map(({ version }) => version),
			),
		)

		expect(held).toEqual(Array.map(tabs, () => Option.some(read.room.version)))
	})

/** A host's tab, in the lobby of the room it created. */
export const createRoom = (table: Table) =>
	Effect.gen(function* () {
		const tab = yield* table.open("/")

		yield* tab.page.click("Create a room")

		return tab
	})

/** A new browser that opened the room's invite link and joined. */
export const joinRoom = (table: Table) =>
	Effect.gen(function* () {
		const tab = yield* table.open(invitePath(table))

		yield* tab.page.click("Join this room")

		return tab
	})

/** A started room of three, each seat in its own browser. */
export const startGame = (table: Table) =>
	Effect.gen(function* () {
		const A = yield* createRoom(table)
		const B = yield* joinRoom(table)
		const C = yield* joinRoom(table)

		yield* A.page.click("Start game with 3 seats")

		return { A, B, C }
	})

/** The host gives the lowest free seat to a bot. */
export const addBot = ({ page }: Tab) => page.click(byId("add-bot"))

export const status = byId("status-banner")

export const clock = byId("clock-status")

/** The entry of the game log that holds `line`. */
export const logged = (line: string) =>
	Locator.inside(Locator.attr("aria-label", "Game log"), Locator.text(line))

/** The line that says the bot plays `seat` until its player joins again. */
export const away = (seat: SeatId) => Locator.inside(clock, Locator.text(`Seat ${seat} is away`))

const target = byId("placement-target")

const targets = Locator.inside(target, Locator.tag("option"))

/** The seat in `tab` places its piece on the first target it is offered, and returns that target. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its tab as every step is.
export const places = ({ page }: Tab, piece: "settlement" | "road") =>
	Effect.gen(function* () {
		// The first option asks for a choice.
		const choice = yield* Effect.fromOption(Array.get(page.root.all(targets), 1))

		const id = yield* Effect.fromNullishOr(choice.attrs?.value)

		yield* page.change(target, id)
		yield* page.click(`Place ${piece}`)

		return id
	})

/** The host runs beneath the rest, so their fibers run on its scheduler. */
const services = (flush: TestHost.Flush) =>
	Layer.succeed(References.MinimumLogLevel, "Warn").pipe(
		Layer.provideMerge(TestHost.layer({ flush })),
		Layer.provideMerge(TestClock.layer()),
	)

type Scenario<E> = (
	table: Table,
) => Effect.Effect<void, E, Layer.Success<ReturnType<typeof services>> | Scope.Scope>

/** Runs `scenario` at its own table, once per render flush. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- called as `describe` is.
export const play = <E>(name: string, scenario: Scenario<E>) =>
	everyFlush({
		name,
		flushes,
		run: flush =>
			Effect.gen(function* () {
				const table = yield* openTable

				// The room and the network run beside the scenario, and either one failing fails it.
				yield* Effect.raceAllFirst([
					scenario(table),
					table.room.failed,
					FiberSet.join(table.background),
				])
			}).pipe(Effect.scoped, Effect.provide(services(flush)), Effect.runPromise),
	})
