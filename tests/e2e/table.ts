import type { SeatId } from "@settle/game-engine"
import { type RoomCode, roomPaths } from "@settle/protocol"
import { defaultClockRules } from "@settle/server/src/durable-objects/game-room/clock"
import { profilesOf, type RoomState } from "@settle/server/src/durable-objects/game-room/room-state"
import {
	accountCookie,
	inProcessRoom,
	type PageEnd,
	upgraded,
} from "@settle/server/test/in-process"
import { App, codeOf } from "@settle/web/src/app/application"
import { type AudioEvent } from "@settle/web/src/audio/player"
import { standardSound } from "@settle/web/src/audio/settings"
import { standardScale } from "@settle/web/src/display/settings"
import { namesOf } from "@settle/web/src/lib/wording"
import site from "@settle/web/src/worker"
import { fakeSocket, type FakeSocket } from "@settle/web/test/fakes/fake-socket"
import { browser as browserLayer, byId, everyFlush, flushes } from "@settle/web/test/harness/play"
import {
	Array,
	Clock,
	Duration,
	Effect,
	Exit,
	FiberSet,
	Layer,
	Option,
	Predicate,
	References,
	Scope,
	String as Str,
} from "effect"
import { Cookies } from "effect/http"
import { TestClock } from "effect/testing"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, vi } from "vite-plus/test"

export const origin = "https://settle.test"

/** One socket a tab dialed, and what became of it. */
type Dial = {
	readonly url: string
	readonly socket: FakeSocket
	/** The frames the room sent on it. */
	readonly frames: Array<string>
	readonly ends: { page: Option.Option<PageEnd>; closed: Option.Option<number> }
}

/** A browser's own state, which outlives its tabs. */
type Browser = { jar: ReadonlyArray<Cookies.Cookie> }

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

	/** A tab of `browser` that opens the page at `path`. */
	const openIn = (browser: Browser, path: string) =>
		Effect.gen(function* () {
			const dials: Array<Dial> = []
			const focused: Array<string> = []
			const sounds: Array<AudioEvent> = []
			let failing = false

			/** Sends `request` as this browser does, with its origin and its cookies, and keeps what it sets. */
			const browse = (request: Request) =>
				Effect.gen(function* () {
					const now = yield* Clock.currentTimeMillis
					const headers = new Headers(request.headers)
					const cookie = Cookies.toRequestCookieHeader(browser.jar, request.url, now)

					headers.set("origin", origin)
					headers.set("host", new URL(origin).host)
					Option.map(Option.fromUndefinedOr(cookie), held => headers.set("cookie", held))

					const response = yield* Effect.promise(() =>
						site.fetch(new Request(request, { headers }), env),
					)

					browser.jar = Cookies.mergeIntoArray(
						browser.jar,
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

			// The tab ends with the table, or when its player closes it.
			const scope = yield* Effect.flatMap(Effect.scope, Scope.fork)

			const page = yield* HtmlPlay.make(App, {
				origin,
				code: codeOf(path),
				sound: standardSound,
				scale: standardScale,
				signInError: Option.none(),
			}).pipe(
				Effect.provide(
					browserLayer({
						fetch: (input, init) => runPromise(browse(new Request(input, init))),
						dial,
						focused,
						sounds,
						scales: [],
					}),
				),
				Scope.provide(scope),
			)

			return {
				browser,
				page,
				dials,
				/** The ids of the elements the page focused, oldest first. */
				focused,
				close: Scope.close(scope, Exit.void),
				/** The next dial fails before it reaches the room. */
				failNextDial: () => {
					failing = true
				},
			}
		})

	/** A browser of its own, with its own cookies, that opens the page at `path`. */
	const open = (path: string) => openIn({ jar: [] }, path)

	/** The same for a browser signed in to the account of `name`. */
	const openAs = (name: string, path: string) =>
		openIn(
			{
				jar: Cookies.mergeIntoArray(
					[],
					origin,
					Cookies.fromSetCookie(`${accountCookie}=${encodeURIComponent(name)}; Path=/`),
					0,
				),
			},
			path,
		)

	return { room, background, addresses, open, openAs, openIn }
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

/** `tab`'s connection breaks without a close, which the room hears as an error. */
export const breaks = (tab: Tab) =>
	Effect.gen(function* () {
		const { socket, ends } = yield* Effect.fromOption(Array.last(tab.dials))

		Option.map(ends.page, end => end.fail())
		socket.closeFromRoom(1006, "")
		yield* TestHost.settle
	})

/** `tab`'s machine goes to sleep: it answers nothing, and the room is never told. */
export const sleeps = (tab: Tab) =>
	Effect.gen(function* () {
		const { ends } = yield* Effect.fromOption(Array.last(tab.dials))

		Option.map(ends.page, end => end.silence())
	})

/** The player closes `tab`. Its browser keeps its cookies. */
export const closes = (tab: Tab) => tab.close.pipe(Effect.andThen(TestHost.settle))

/** The path of the room's invite link. */
/** The room's invite link, as a path. */
export const invitePath = ({ addresses }: Table) => Option.getOrThrow(Array.last(addresses))

export const roomCode = (table: Table) => Option.getOrThrow(codeOf(invitePath(table)))

const roomUrl = (path: (code: RoomCode) => string) => (table: Table) =>
	`${Str.replace(/^http/, "ws")(origin)}${path(roomCode(table))}`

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

/** The browser of `tab` opens the room's link again, in a new tab. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its table as every step is.
export const reopens = (table: Table, { browser }: Tab) =>
	Effect.gen(function* () {
		const tab = yield* table.openIn(browser, invitePath(table))

		yield* TestHost.settle

		return tab
	})

/** A started room of three, each seat in its own browser. */
export const startGame = (table: Table) =>
	Effect.gen(function* () {
		const A = yield* createRoom(table)
		const B = yield* joinRoom(table)
		const C = yield* joinRoom(table)

		yield* A.page.click("Start game with 3 players")

		return { A, B, C }
	})

/** The host gives the lowest free seat to a bot. */
export const addBot = ({ page }: Tab) => page.click(byId("add-bot"))

export const status = byId("status-banner")

export const clock = byId("clock-status")

/** The entry of the game log that holds `line`, which may be a part of it. */
export const logged = (line: string) =>
	Locator.inside(Locator.attr("aria-label", "Game log"), Locator.text(line, { exact: false }))

/** The sentence that says what happens now, or what this seat must do. */
export const turn = byId("turn-status")

/** The card of `seat` beside the board. */
export const seatCard = (seat: SeatId) => byId(`seat-${seat}`)

/** The tag that says the bot plays `seat` until its player joins again. */
export const away = (seat: SeatId) => Locator.inside(seatCard(seat), Locator.text("Away"))

/** The clocks every room here runs with. */
export const { pace, think, cleanup } = defaultClockRules

/** The places on the board this tab may press. */
export const targets = Locator.inside(byId("board-targets"), Locator.tag("button"))

/** Presses the first place the board offers in `tab`, and returns its id. */
const pressesFirstTarget = ({ page }: Tab) =>
	Effect.gen(function* () {
		const target = yield* Effect.fromOption(Array.head(page.root.all(targets)))
		const id = yield* Effect.fromNullishOr(target.attrs?.id)

		yield* page.click(byId(id))

		return id
	})

/** The seat in `tab` places its piece on the first target it is offered. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its tab as every step is.
export const places = (tab: Tab, piece: "settlement" | "road") =>
	Effect.gen(function* () {
		yield* tab.page.expect(turn).toHaveText(new RegExp(`^Place a ${piece}`))
		yield* pressesFirstTarget(tab)
	})

export const roll = byId("roll")

export const endTurn = byId("end-turn")

/** Lets the bots move, one at a time, until `tab` shows `ready`. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its table as every step is.
export const untilShown = (table: Table, tab: Tab, ready: Locator.Locator) =>
	Effect.gen(function* () {
		// A bot's whole turn is far shorter than this.
		for (let moves = 0; moves < 200; moves++) {
			if (tab.page.root.all(ready).length > 0) return
			yield* passes(table, pace)
		}

		yield* tab.page.expect(ready).toExist()
	})

/** The player rolls, moves the robber if the roll was a seven, and ends the turn. */
export const takesTurn = (tab: Tab) =>
	Effect.gen(function* () {
		const { page } = tab

		yield* page.click(roll)

		// The board also offers places for every piece the roll paid for.
		if (page.root.all(Locator.attr("aria-label", /^Robber: /)).length > 0) {
			yield* page.expect(turn).toHaveText("Move the robber")
			yield* pressesFirstTarget(tab)

			if (page.root.all(byId("victim-0")).length > 0) yield* page.click(byId("victim-0"))
		}

		yield* page.click(endTurn)
	})

/** The room as it is stored, which must still be there. */
export const storedRoom = ({ room }: Table) =>
	Effect.map(room.stored, read =>
		read.kind === "ready" ? read.room : expect.unreachable(`The room is ${read.kind}`),
	)

/** What the table calls each of its seats now: a guest's name is drawn as they sit down. */
export const namesAt = (table: Table) =>
	Effect.map(storedRoom(table), room =>
		namesOf({ profiles: profilesOf(room), colors: room.colors }),
	)

/** The stored room has the fields of `expected`. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its table as every step is.
export const holds = (table: Table, expected: Partial<RoomState>) =>
	Effect.map(storedRoom(table), room => expect(room).toMatchObject(expected))

/** The room is deleted, with its alarm. */
export const isGone = ({ room }: Table) =>
	Effect.map(room.stored, read => {
		expect(read).toEqual({ kind: "missing" })
		expect(room.alarm()).toEqual(Option.none())
	})

/** A player alone with two bots, whose own first placement runs. */
export const startSolo = (table: Table) =>
	Effect.gen(function* () {
		const A = yield* createRoom(table)

		yield* addBot(A)
		yield* addBot(A)
		yield* A.page.click("Start game with 3 players")

		return A
	})

/** `startSolo`, placed, with `A` to roll on a fresh clock. */
export const startPlaying = (table: Table) =>
	Effect.gen(function* () {
		const A = yield* startSolo(table)

		yield* places(A, "settlement")
		yield* places(A, "road")
		yield* passes(table, 8 * think)
		yield* places(A, "settlement")
		yield* places(A, "road")
		yield* A.page.expect(clock).toHaveText("10s")

		return A
	})

/** While `duration` passes with nobody connected, the room makes no move and stores nothing. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a step, called with its table as every step is.
export const staysPaused = (table: Table, duration: Duration.Input) =>
	Effect.gen(function* () {
		const before = yield* storedRoom(table)
		const since = Option.getOrThrow(before.emptySince)

		// Nothing wakes the room but its own deletion.
		expect(table.room.alarm()).toEqual(Option.some(since + cleanup))
		yield* passes(table, duration)

		const after = yield* storedRoom(table)

		expect(after).toEqual(before)

		return before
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
