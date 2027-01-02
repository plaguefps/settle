import assert from "node:assert/strict"
import { createRequire } from "node:module"
import {
	Array,
	Clock,
	Effect,
	Number as Num,
	Option,
	Random,
	Record,
	Schema,
	String as Str,
} from "effect"
import { factorOf, fitsQuery, ScaleStep } from "../src/display/settings.ts"
import { httpsFront } from "./harness/https-front.mjs"

const require = createRequire(import.meta.url)

const playwright = require(process.env.PLAYWRIGHT_MODULE || "playwright-core")

const browserName = process.env.ROOM_BROWSER || "chromium"

const browserType = {
	chromium: playwright.chromium,
	firefox: playwright.firefox,
	webkit: playwright.webkit,
}[browserName]

assert.ok(browserType, `ROOM_BROWSER is chromium, firefox or webkit, not ${browserName}`)

const stack = process.env.BOARD_TEST_ORIGIN

// No default: another checkout's stack may hold any port.
assert.ok(stack, "Set BOARD_TEST_ORIGIN to the url that vpr dev printed.")

const origin = browserName === "webkit" ? await httpsFront(stack) : stack

const evidence = process.env.ROOM_EVIDENCE || "/tmp/settle-room-evidence"

const journey = process.env.ROOM_JOURNEY || "setup"

/** Recording a video of each tab halves the speed of a journey, so it is asked for. */
const videos = process.env.ROOM_VIDEO === "1"

const ids = ["A", "B", "C", "D"]

/** What the page calls a bot's seat: the colour it plays. */
const colorNames = { red: "Red", blue: "Blue", orange: "Orange", white: "White" }

const terrains = {
	forest: "lumber",
	pasture: "wool",
	fields: "grain",
	hills: "brick",
	mountains: "ore",
}

const resources = ["lumber", "brick", "wool", "grain", "ore"]

const empty = () => ({ lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 })

const costs = {
	road: { ...empty(), lumber: 1, brick: 1 },
	settlement: { ...empty(), lumber: 1, brick: 1, wool: 1, grain: 1 },
	city: { ...empty(), grain: 2, ore: 3 },
	development: { ...empty(), wool: 1, grain: 1, ore: 1 },
}

const errors = []

const toJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown))

const p = thunk => Effect.promise(thunk)

const record = (event, detail) =>
	Effect.sync(() => process.stdout.write(`${toJson({ event, ...detail })}\n`))

const sum = Num.sumAll

const affords = (hand, cost) => Array.every(resources, r => hand[r] >= cost[r])

const status = page => p(() => page.locator("#turn-status").textContent())

const decode = Schema.decodeSync(Schema.fromJsonString(Schema.Unknown))

/** What each tab exchanged with the room: the attempts it sent, the replies, and the last view it was sent. */
const wires = new Map()

const isRoom = socket => Str.includes("/api/rooms/")(socket.url())

/** Starts recording what `page` exchanges with the room. */
const track = page => {
	const wire = { sent: [], replies: [], last: Option.none() }
	wires.set(page, wire)
	page.on("websocket", socket => {
		if (!isRoom(socket)) return
		socket.on("framesent", ({ payload }) => wire.sent.push(decode(String(payload))))
		socket.on("framereceived", ({ payload }) => {
			const frame = decode(String(payload))

			if (frame.kind === "snapshot") wire.last = Option.some(frame)
			else wire.replies.push(frame)
		})
	})
}

const lastFrame = page => Option.getOrThrow(wires.get(page).last)

/** The color the room drew for the seat, as a name. */
const colorOf = (page, id) => colorNames[lastFrame(page).colors[id]]

/** What `page` calls seat `id`: the name its player was given, or a bot's colour. */
const nameOf = (page, id) =>
	Option.match(
		Array.findFirst(lastFrame(page).profiles, ({ seat }) => seat === id),
		{ onNone: () => colorOf(page, id), onSome: ({ name }) => name },
	)

/** The seat's own view, as the room last sent it. */
const viewOf = page => lastFrame(page).stage.view

const until = (what, ready) =>
	Effect.gen(function* () {
		for (let tries = 0; tries < 1000; tries++) {
			if (ready() === true) return
			yield* Effect.sleep("20 millis")
		}

		assert.fail(`never happened: ${what}`)
	})

/** The resources the tab lists as its own. It lists only those the seat holds. */
const ownHand = page =>
	p(() => page.locator("[data-slot=resources] li").allTextContents()).pipe(
		Effect.map(rows => {
			const hand = empty()

			for (const row of rows) {
				const [, count, resource] = Option.getOrThrow(Str.match(/(\d+) (\w+)/)(row))
				hand[resource] = Number(count)
			}

			return hand
		}),
	)

/** Every seat's card total as one tab shows it: its own cards face up, the others' as a count of backs. */
const cardCounts = page =>
	Effect.gen(function* () {
		const others = yield* p(() =>
			page.locator("[data-slot=seat-summary]:has([data-slot=cards])").evaluateAll(seats => {
				const counts = {}

				for (const seat of seats)
					counts[seat.id.replace("seat-", "")] = Number(
						seat.querySelector("[data-slot=cards]").textContent,
					)

				return counts
			}),
		)

		const own = yield* ownHand(page)

		return { ...others, [viewOf(page).own.id]: sum(Record.values(own)) }
	})

/** What each seat is marked as: `You`, `Bot`, `Away`, or nothing. */
const tagsOf = page =>
	p(() =>
		page.locator("[data-slot=seat-summary]").evaluateAll(seats => {
			const tags = {}

			for (const seat of seats)
				tags[seat.id.replace("seat-", "")] =
					seat.getAttribute("aria-label") === "You"
						? "You"
						: String(seat.querySelector("[data-slot=tag]")?.textContent ?? "")

			return tags
		}),
	)

/** Waits until the tab tags seat `id` as `tag`, or with no tag for "". */
const tagShows = (page, id, tag, timeout = 60000) =>
	p(() =>
		page.waitForFunction(
			([id, tag]) =>
				String(document.querySelector(`#seat-${id} [data-slot=tag]`)?.textContent ?? "") === tag,
			[id, tag],
			{ timeout },
		),
	)

/** Each tab shows exactly one hand, its own seat's. */
const assertPrivate = seats =>
	Effect.gen(function* () {
		for (const seat of seats) {
			const hands = yield* p(() =>
				seat.page.locator("[data-slot=resources], #discard-hand").count(),
			)

			assert.equal(hands, 1, `seat ${seat.id} sees one hand`)
			const tags = yield* tagsOf(seat.page)
			assert.equal(tags[seat.id], "You", `seat ${seat.id} sees its own hand`)
			assert.equal(viewOf(seat.page).own.id, seat.id)
		}
	})

/** Everything an accepted or rejected action can change in the acting tab. */
const watched = [
	"#turn-status",
	"#turn-error",
	"[data-slot=seat-summaries]",
	'[aria-label="Game log"]',
	"[data-slot=hand]",
	"#actions",
]

/** Controls that are disabled only while an action awaits the room's answer. */
const busy = ":is(#roll, #end-turn, [id^=victim-], #trade-close-proposer)[data-disabled]"

const signature = page =>
	p(() =>
		page.evaluate(selectors => {
			let text = ""

			for (const selector of selectors) {
				for (const node of document.querySelectorAll(selector)) text += String(node.textContent)

				text += "|"
			}

			return text
		}, watched),
	)

/** Runs one input in `page`, then waits for the room's answer to render and the tab to accept input again. */
const act = (page, input) =>
	Effect.gen(function* () {
		const wire = wires.get(page)
		const sent = wire.sent.length
		const version = lastFrame(page).version
		const before = yield* signature(page)
		yield* p(input)
		yield* until("the input sent an attempt", () => wire.sent.length > sent)
		const { id } = wire.sent[sent]
		yield* until("the room's reply and view", () =>
			Array.some(
				wire.replies,
				reply =>
					(reply.kind === "accepted" && reply.id === id && lastFrame(page).version > version) ||
					(reply.kind === "rejected" && Str.includes(String(id))(toJson(reply.id))),
			),
		)
		yield* p(() =>
			page.waitForFunction(
				([before, selectors, busy]) => {
					let text = ""

					for (const selector of selectors) {
						for (const node of document.querySelectorAll(selector)) text += String(node.textContent)

						text += "|"
					}

					return text !== before && document.querySelectorAll(busy).length === 0
				},
				[before, watched, busy],
			),
		)
	})

/** Waits until every tab has drawn the newest view any of them was sent. */
const sync = seats =>
	Effect.gen(function* () {
		const versionOf = ({ page }) => lastFrame(page).version

		yield* until("every tab holds the same view", () =>
			Array.every(seats, seat => versionOf(seat) === versionOf(seats[0])),
		)

		yield* p(() =>
			Promise.all(
				Array.map(seats, ({ page }) =>
					page.evaluate(
						() =>
							// oxlint-disable-next-line effecttsgo/new-promise -- Runs in the page, where effect is not loaded.
							new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))),
					),
				),
			),
		)
	})

/**
 * A finger that starts on a slider and moves up the screen scrolls the page, and one that moves along
 * the slider sets it. Only Chromium lets a test move a finger as the system does.
 */
const scrollsOverSliders = (page, guest) =>
	Effect.gen(function* () {
		const desktop = page.viewportSize()
		const cdp = yield* p(() => page.context().newCDPSession(page))

		const touch = (type, touchPoints) =>
			p(() => cdp.send("Input.dispatchTouchEvent", { type, touchPoints }))

		const swipe = ({ slider, from, dx, dy }) =>
			Effect.gen(function* () {
				yield* p(() =>
					slider.evaluate(input => {
						input.scrollIntoView({ block: "center" })
					}),
				)

				const knob = yield* p(() => slider.boundingBox())
				const start = { x: knob.x + knob.width / 2 + from, y: knob.y + knob.height / 2 }
				const before = yield* p(() => page.evaluate(() => window.scrollY))

				yield* touch("touchStart", [start])

				for (const step of Array.range(1, 10)) {
					yield* touch("touchMove", [{ x: start.x + dx * step, y: start.y + dy * step }])
					yield* p(() => page.waitForTimeout(16))
				}

				yield* touch("touchEnd", [])
				yield* p(() => page.waitForTimeout(300))

				return (yield* p(() => page.evaluate(() => window.scrollY))) - before
			})

		yield* p(() => page.setViewportSize({ width: 390, height: 844 }))

		// Written out, not read from the page, which could be wrong everywhere alike.
		const sliders = [
			{ id: "points-to-win", usual: 10, step: 1, unit: "points" },
			{ id: "turn-timer", usual: 60, step: 5, unit: "seconds" },
			{ id: "card-limit", usual: 7, step: 1, unit: "cards" },
		]

		// The guest sees what the room has, not what the host's slider shows.
		const hears = ({ id, unit }, number) =>
			p(() =>
				guest.locator(`#${id}-name + [data-slot=setting]:text-is("${number} ${unit}")`).waitFor(),
			)

		// All of them before any is touched, for "Usual rules" would put a wrong one right.
		for (const setting of sliders) {
			const first = yield* p(() => page.locator(`#${setting.id}`).inputValue())
			assert.equal(Number(first), setting.usual, `${setting.id} starts at the usual value`)
			yield* hears(setting, setting.usual)
		}

		for (const setting of sliders) {
			const { id, usual, step, unit } = setting
			const slider = page.locator(`#${id}`)
			const shown = guest.locator(`#${id}-name + [data-slot=setting]`)
			const value = p(() => slider.inputValue()).pipe(Effect.map(Number))

			const reset = Effect.gen(function* () {
				yield* p(() => page.locator("#usual-rules").click())
				yield* hears(setting, usual)
			})

			// On the groove, away from the knob, where a press alone already moves it, and on the knob.
			for (const from of [100, 0]) {
				const scrolled = yield* swipe({ slider, from, dx: 0, dy: -12 })
				assert.ok(scrolled > 0, `a finger moving up over ${id} scrolls the page`)
				const kept = yield* value
				assert.equal(kept, usual, `scrolling does not change ${id}`)
				const heard = yield* p(() => shown.textContent())
				assert.equal(heard, `${usual} ${unit}`, `scrolling sends no ${id}`)
			}

			// The first key counts, though the scroll from the knob had not moved the slider.
			yield* p(() => slider.press("ArrowRight"))
			yield* hears(setting, usual + step)
			yield* reset

			// From the knob, where the press alone sets nothing: only the finger's way along does.
			yield* swipe({ slider, from: 0, dx: 6, dy: 0 })
			const dragged = yield* value
			assert.ok(dragged > usual, `a finger to the right raises ${id}`)
			yield* hears(setting, dragged)
			yield* reset
		}

		yield* p(() => page.setViewportSize(desktop))
	})

/**
 * The host changes every rule that has words of its own, and nothing moves in either tab. A guest's
 * tiles have no sliders, so a longer note would show there first. On a phone each tile has its own row.
 */
const settingsKeepTheLayout = (page, guest) =>
	Effect.gen(function* () {
		const desktop = page.viewportSize()

		const tops = tab =>
			p(() =>
				tab.evaluate(() =>
					globalThis.Array.from(
						document.querySelectorAll(
							"[aria-label=Seats] li, [aria-label=Rules] h2, [aria-label=Rules] p, #invite-link",
						),
						element => Math.round(element.getBoundingClientRect().top + window.scrollY),
					),
				),
			)

		const says = (id, words) => p(() => guest.locator(`#${id}-note`, { hasText: words }).waitFor())

		const changes = [
			["friendly-robber", "Space", "The robber keeps off"],
			["hide-bank-cards", "Space", "Nobody sees"],
			["points-to-win", "Home", "With the friendly robber on"],
			["points-to-win", "End", "More than buildings can give"],
			["card-limit", "End", "or more discards half"],
		]

		// The lobby's buttons stay ready all along: a flash lasts one round trip, so watch for it.
		const buttons = "#start-game, #add-bot, [id^=remove-seat-]"
		yield* p(() => page.locator("#start-game:not([data-disabled])").waitFor())
		yield* p(() =>
			page.evaluate(buttons => {
				globalThis.flashed = []

				for (const button of document.querySelectorAll(buttons))
					new MutationObserver(() => {
						if ("disabled" in button.dataset) globalThis.flashed.push(button.id)
					}).observe(button, { attributeFilter: ["data-disabled"] })
			}, buttons),
		)

		for (const size of [desktop, { width: 390, height: 844 }]) {
			for (const tab of [page, guest]) yield* p(() => tab.setViewportSize(size))
			const before = [yield* tops(page), yield* tops(guest)]

			for (const [id, key, words] of changes) {
				yield* p(() => page.locator(`#${id}`).press(key))
				yield* says(id, words)
				const now = [yield* tops(page), yield* tops(guest)]
				assert.deepEqual(now, before, `${key} on ${id} moves nothing at ${size.width}px`)
			}

			yield* p(() => page.locator("#usual-rules").click())
			yield* says("points-to-win", "The usual game.")
			yield* says("friendly-robber", "The robber can go")
		}

		const flashed = yield* p(() => page.evaluate(() => globalThis.flashed))
		assert.deepEqual(flashed, [], "the lobby's buttons stay ready while the settings change")

		for (const tab of [page, guest]) yield* p(() => tab.setViewportSize(desktop))
	})

/** The arrow keys set the volume, except on a slider, which they move, and the next visit keeps it. */
const arrowsSetVolume = (page, guest) =>
	Effect.gen(function* () {
		const shows = level =>
			p(() => page.locator(`#sound-open [data-slot=volume]:text-is("${level}")`).waitFor())

		const press = key => p(() => page.keyboard.press(key))

		yield* shows("80%")

		// The corner's pictures say their names to a pointer that rests on them.
		const names = name =>
			p(() => page.locator(`[data-slot=corner-tip]:text-is("${name}"):visible`).waitFor())

		yield* p(() => page.locator("#sound-open").hover())
		yield* names("Sound 80%")
		yield* press("ArrowDown")
		yield* names("Sound 70%")
		yield* p(() => page.locator("#leave-room").hover())
		yield* names("Leave Room")
		yield* p(() => page.mouse.move(0, 0))
		yield* p(() => page.locator("[data-slot=corner-tip]:visible").waitFor({ state: "detached" }))
		yield* shows("70%")

		const points = page.locator("#points-to-win")
		yield* p(() => points.focus())
		yield* press("ArrowUp")
		yield* p(() =>
			guest.locator('#points-to-win-name + [data-slot=setting]:text-is("11 points")').waitFor(),
		)
		yield* shows("70%")
		yield* press("End")
		yield* press("ArrowUp")
		yield* shows("70%")
		yield* p(() => page.locator("#usual-rules").click())

		yield* p(() => page.locator("#sound-open").click())
		yield* p(() => page.locator("#mute").click())
		yield* shows("Off")
		yield* press("Escape")
		yield* p(() => page.reload())
		yield* shows("Off")
		yield* press("ArrowUp")
		yield* shows("70%")
		yield* press("ArrowUp")
		yield* shows("80%")
	})

/**
 * Reloads a seated tab, and has the server refuse the first socket it opens. The browser learns no
 * more of that than of a lost network, and the tab returns to its seat without joining again.
 */
const reloadWithoutFirstSocket = page =>
	Effect.gen(function* () {
		const seated = yield* p(() => page.locator("[data-slot=you]").textContent())

		yield* p(() =>
			page.addInitScript(() => {
				const Real = window.WebSocket

				window.WebSocket = class extends Real {
					constructor(url, protocols) {
						const refuse =
							/\/api\/rooms\//.test(url) && sessionStorage.getItem("refuse-socket") === "1"

						if (refuse) sessionStorage.setItem("refuse-socket", "done")
						// No room has this path, so the upgrade gets a 404.
						super(refuse ? new URL("/api/refused", url) : url, protocols)
					}
				}
			}),
		)
		yield* p(() => page.evaluate(() => sessionStorage.setItem("refuse-socket", "1")))
		yield* p(() => page.reload())
		yield* p(() => page.locator("[data-slot=you], #join-room").first().waitFor())
		const refused = yield* p(() => page.evaluate(() => sessionStorage.getItem("refuse-socket")))
		assert.equal(refused, "done", "the first socket after the reload was refused")
		const joins = yield* p(() => page.locator("#join-room").count())
		assert.equal(joins, 0, "a seated tab is not asked to join after its first socket fails")
		const you = yield* p(() => page.locator("[data-slot=you]").textContent())
		assert.equal(you, seated, "the tab has its seat back")
		yield* record("reload-without-first-socket", { you })
	})

/**
 * A guest changes their name in the lobby, and everyone sees it.
 * The name is plain ASCII: Playwright misreads any other letter in the frames of a Firefox page.
 */
const renames = (page, host) =>
	Effect.gen(function* () {
		const number = nameOf(page, "C").slice(-5)
		yield* p(() => page.locator("#rename-open").click())
		yield* p(() => page.locator("#rename").fill("Zoe"))
		yield* p(() => page.keyboard.press("Enter"))
		yield* p(() => page.locator("#rename").waitFor({ state: "detached" }))
		yield* p(() =>
			host.locator("#seat-C [data-slot=player]", { hasText: `Zoe${number}` }).waitFor(),
		)
		yield* until("the guest sees their new name", () => nameOf(page, "C") === `Zoe${number}`)
		const focused = yield* p(() => page.evaluate(() => document.activeElement?.id))
		assert.equal(focused, "rename-open", "the focus is back on the name")
	})

/** The host sets how many points win, with the slider's keys, and waits until every guest is told. */
const choosePoints = (seats, points) =>
	Effect.gen(function* () {
		const slider = seats[0].page.locator("#points-to-win")

		const usual = yield* p(() => slider.inputValue())

		for (let at = Number(usual); at > points; at--) yield* p(() => slider.press("ArrowLeft"))

		for (const { page } of Array.drop(seats, 1))
			yield* p(() =>
				page
					.locator(`#points-to-win-name + [data-slot=setting]:text-is("${points} points")`)
					.waitFor(),
			)
	})

/** Opens a room and starts its game. `prepare` acts in the full lobby first. */
const openRoom = (browser, count, prepare = () => Effect.void) =>
	Effect.gen(function* () {
		const seats = []

		for (const id of Array.take(ids, count)) {
			const context = yield* newPlayer(browser, {
				viewport: { width: 1280, height: 800 },
				hasTouch: true,
				video: `${journey}-${count}-seat-${id}`,
			})

			const page = yield* p(() => context.newPage())
			page.setDefaultTimeout(20000)
			page.on("pageerror", error => errors.push(`${id}: ${error.message}`))
			track(page)
			seats.push({ id, page, context })
		}

		const host = seats[0].page
		yield* p(() => host.goto(`${origin}/`))
		yield* p(() => host.locator("#create-room").click())
		yield* p(() => host.waitForURL(/\/r\/[a-z0-9]+$/))
		const invite = host.url()
		yield* record("room", { invite, seats: count })

		for (const seat of Array.drop(seats, 1)) {
			yield* p(() => seat.page.goto(invite))
			yield* p(() => seat.page.locator("#join-room").click())
			yield* p(() => seat.page.locator("[data-slot=you]").waitFor())
			const you = yield* p(() => seat.page.locator("[data-slot=you]").textContent())
			assert.equal(you, `You are ${nameOf(seat.page, seat.id)}`, "the page says who you are")
			assert.match(you, /^You are [A-Z][a-z]+#\d{4}$/, "a guest has a name and a number")
			const { viewer } = lastFrame(seat.page).stage
			assert.equal(viewer, seat.id, "the room assigns the lowest free seat")
		}

		if (browserName === "chromium" && journey === "setup" && count === 3)
			yield* scrollsOverSliders(host, seats[1].page)

		if (journey === "setup" && count === 3) {
			yield* settingsKeepTheLayout(host, seats[1].page)
			yield* arrowsSetVolume(host, seats[1].page)
			yield* reloadWithoutFirstSocket(host)
			yield* renames(seats[2].page, host)
		}

		yield* prepare(seats)
		const early = journey === "setup" && count === 3

		// A rule changed the moment before the start is one the game is played by.
		if (early) yield* p(() => host.locator("#turn-timer").press("End"))

		yield* p(() =>
			host.getByRole("button", { name: `Start game with ${count} players`, exact: true }).click(),
		)

		for (const seat of seats) {
			yield* p(() => seat.page.locator("#turn-status").waitFor())
			yield* p(() => seat.page.locator('[data-slot="board"]').waitFor())
		}

		yield* sync(seats)

		if (early)
			for (const seat of seats)
				assert.equal(
					lastFrame(seat.page).settings.turnSeconds,
					240,
					`seat ${seat.id} plays by the last rule the host chose`,
				)

		return seats
	})

const closeRoom = seats =>
	Effect.gen(function* () {
		for (const seat of seats) yield* p(() => seat.context.close())
	})

/** The seat whose turn it is, as the first tab marks it. */
const activeSeat = page =>
	p(() =>
		page.locator("[data-slot=seat-summary][aria-current=true]").first().getAttribute("id"),
	).pipe(Effect.map(Str.replace("seat-", "")))

const actorOf = seats =>
	Effect.gen(function* () {
		const id = yield* activeSeat(seats[0].page)

		return Option.getOrThrowWith(
			Array.findFirst(seats, seat => seat.id === id),
			() => new Error(`No tab holds seat ${id}`),
		)
	})

/** The seats in the order they play. The room draws who goes first, so call it before anyone places. */
const inTurnOrder = seats =>
	Effect.map(actorOf(seats), first => {
		const at = seats.indexOf(first)

		return [...Array.drop(seats, at), ...Array.take(seats, at)]
	})

/** Where a place lies on the screen. The board draws the island's middle 10 units above its own. */
const canvasPoint = (page, id) =>
	Effect.gen(function* () {
		yield* p(() => page.locator('[data-slot="board"]').scrollIntoViewIfNeeded())
		const bounds = yield* p(() => page.locator('[data-slot="board"]').boundingBox())
		const scale = Math.min(bounds.width / 692, bounds.height / 616)

		if (Str.startsWith("h:")(id)) {
			const [q, r] = Array.map(id.slice(2).split(":"), Number)

			return {
				x: bounds.x + bounds.width / 2 + (Math.sqrt(3) / 2) * 58 * (2 * q + r) * scale,
				y: bounds.y + bounds.height / 2 + (29 * 3 * r - 10) * scale,
			}
		}

		const vertices = Array.map(Array.fromIterable(id.matchAll(/v:(-?\d+):(-?\d+)/g)), match => ({
			x: ((Number(match[1]) * Math.sqrt(3)) / 2) * 58,
			y: Number(match[2]) * 29,
		}))

		return {
			x:
				bounds.x +
				bounds.width / 2 +
				(sum(Array.map(vertices, v => v.x)) / vertices.length) * scale,
			y:
				bounds.y +
				bounds.height / 2 +
				(sum(Array.map(vertices, v => v.y)) / vertices.length - 10) * scale,
		}
	})

const players = []

/** One player's browser: a cookie jar of its own. `video` names the folder for its video. */
const newPlayer = (browser, { video, ...options }) =>
	Effect.gen(function* () {
		const context = yield* p(() =>
			browser.newContext({
				// WebKit reaches the stack through a certificate made for this run.
				ignoreHTTPSErrors: browserName === "webkit",
				// A journey reads each hand as soon as its view arrives, so no card may still be in the air.
				reducedMotion: "reduce",
				...(videos && { recordVideo: { dir: `${evidence}/${video}` } }),
				...options,
			}),
		)

		players.push(context)

		// Players have no DevTools panel. In Firefox, Tab goes into its iframe and does not come out.
		yield* p(() =>
			context.route("**/@effect-ui/devtools", route =>
				route.fulfill({ contentType: "text/javascript", body: "" }),
			),
		)

		return context
	})

const focusedId = page => p(() => page.evaluate(() => document.activeElement?.id ?? ""))

const tabTo = (page, id) =>
	Effect.gen(function* () {
		const visited = []

		for (let i = 0; i < 120; i++) {
			const focused = yield* focusedId(page)

			if (focused === id) return
			visited.push(focused || "-")
			yield* p(() => page.keyboard.press("Tab"))
		}

		assert.fail(`Could not tab to ${id}; focus went ${Array.join(visited, " ")}`)
	})

const waitFocus = (page, id) =>
	p(() => page.waitForFunction(id => document.activeElement?.id === id, id))

/** The places the board offers in this tab, once it offers any: the id of each, and its name. */
const targetsOf = page =>
	Effect.gen(function* () {
		yield* p(() => page.locator("#board-targets button").first().waitFor())

		return yield* p(() =>
			page.locator("#board-targets button").evaluateAll(buttons => {
				const targets = []

				for (const button of buttons)
					targets.push({ id: button.id, label: String(button.getAttribute("aria-label")) })

				return targets
			}),
		).pipe(
			Effect.map(Array.map(({ id, label }) => ({ id: Str.replace("target-", "")(id), label }))),
		)
	})

/** The button of one place. Its id holds colons, so it is found by attribute. */
const targetButton = (page, id) => page.locator(`[id="target-${id}"]`)

/** A point 22 board units under the middle of a road, or beside an upright one, where a hex begins. A road is 58 long. */
const besideRoad = (page, id) =>
	Effect.gen(function* () {
		const [a, b] = yield* Effect.forEach(
			id.match(/v:-?\d+:-?\d+/g),
			vertex => canvasPoint(page, vertex),
			{ concurrency: 1 },
		)

		return {
			x: (a.x + b.x) / 2 - Math.sign(b.x - a.x || 1) * (b.y - a.y) * (22 / 58),
			y: (a.y + b.y) / 2 + Math.abs(b.x - a.x) * (22 / 58),
		}
	})

/** Places by a click on the board itself, at the point where the piece will stand. */
const clickBoard = (page, id) =>
	Effect.gen(function* () {
		const point = yield* canvasPoint(page, id)
		yield* act(page, () => page.mouse.click(point.x, point.y))
	})

/** Makes the page's next message name `to` where it names `from`, so the room gets a move the page would never offer. */
const misdirectNext = (page, from, to) =>
	p(() =>
		page.evaluate(
			([from, to]) => {
				// oxlint-disable-next-line typescript/unbound-method -- Called below with the socket as `this`.
				const { send } = WebSocket.prototype

				WebSocket.prototype.send = function (frame) {
					// The DevTools overlay sends on a socket of its own, at any time.
					// oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
					if (!this.url.includes("/api/")) return send.call(this, frame)
					WebSocket.prototype.send = send
					// oxlint-disable-next-line effecttsgo/prefer-effect-string, typescript/no-base-to-string -- Runs in the page, where effect is not loaded; the app sends text.
					send.call(this, String(frame).replace(from, to))
				}
			},
			[from, to],
		),
	)

/** The pieces the tab's own view gives a seat. */
const piecesOf = (page, id) => {
	const view = viewOf(page)
	const mine = Array.filter(piece => piece.seat === id)

	return {
		settlements: Array.map(mine(view.settlements ?? view.buildings), ({ vertex }) => vertex),
		roads: Array.map(mine(view.roads), ({ edge }) => edge),
	}
}

const placeSetup = (seats, count, input) =>
	Effect.gen(function* () {
		const totals = Record.fromEntries(Array.map(Array.take(ids, count), id => [id, empty()]))
		const order = yield* inTurnOrder(seats)
		const first = order[0]
		const snake = [...order, ...Array.reverse(order)]

		for (let step = 0; step < count * 4; step++) {
			const actor = yield* actorOf(seats)
			assert.equal(actor.id, snake[Math.floor(step / 2)].id, `the snake order at step ${step}`)
			const page = actor.page
			const [{ id: target, label }] = yield* targetsOf(page)

			for (const other of Array.filter(seats, seat => seat !== actor)) {
				const offered = yield* p(() => other.page.locator("#board-targets button").count())
				assert.equal(offered, 0, `only seat ${actor.id}'s tab offers places at step ${step}`)
			}

			assert.match(label, step % 2 === 0 ? /^Settlement: / : /^Road: /)

			if (step >= count * 2 && step % 2 === 0)
				for (const match of label.matchAll(/(forest|pasture|fields|hills|mountains) \d+/g))
					totals[actor.id][terrains[match[1]]]++

			if (input !== "keyboard" && step === count * 2) {
				// The room refuses a settlement on a taken place, and the tab says why and lets the player go on.
				const [taken] = piecesOf(page, actor.id).settlements
				yield* misdirectNext(page, target, taken)
				yield* clickBoard(page, target)
				const refusal = yield* p(() => page.locator("#turn-error").textContent())
				assert.equal(refusal, "That place is already taken.")
				yield* p(() =>
					page.screenshot({ path: `${evidence}/refused-settlement-${count}.png`, fullPage: true }),
				)
				yield* targetsOf(page)
			}

			if (input === "keyboard") {
				yield* waitFocus(page, "board-targets")
				yield* tabTo(page, `target-${target}`)
				yield* act(page, () => page.keyboard.press(step % 2 === 0 ? "Enter" : "Space"))
			} else if (step === 1) {
				yield* act(page, () =>
					targetButton(page, target).evaluate(button => {
						button.click()
						button.click()
					}),
				)
			} else if (step === 2 || step === 3) {
				const point = yield* canvasPoint(page, target)

				if (step === 3) {
					yield* p(() => page.touchscreen.tap(point.x, point.y))
					yield* p(() => page.locator("#build-here").waitFor())
					// A tap beside the road, a little into the hex, lets go of it and neither builds nor picks another.
					const beside = yield* besideRoad(page, target)
					yield* p(() => page.touchscreen.tap(beside.x, beside.y))
					yield* p(() => page.locator("#build-here").waitFor({ state: "detached" }))
				}

				// A finger's first tap only shows the piece there, and the second one builds it.
				yield* p(() => page.touchscreen.tap(point.x, point.y))
				yield* act(page, () => page.locator("#build-here").tap())
			} else yield* clickBoard(page, target)

			yield* sync(seats)

			const last = step === count * 4 - 1
			const next = last ? actor : yield* actorOf(seats)
			yield* waitFocus(page, last ? "roll" : next === actor ? "board-targets" : "turn-status")

			for (const seat of seats) {
				const placed = piecesOf(seat.page, actor.id)
				assert.equal(
					Array.last(step % 2 === 0 ? placed.settlements : placed.roads).pipe(Option.getOrThrow),
					target,
					`seat ${seat.id}'s tab holds the piece where seat ${actor.id} clicked`,
				)
				const newest = yield* p(() => seat.page.locator("#game-log p").allTextContents())
				const who = seat === actor ? "You" : nameOf(seat.page, actor.id)
				assert.ok(
					Array.some(Array.take(newest, 2), Str.startsWith(`${who} placed a `)),
					`seat ${seat.id}'s log says who placed it: ${toJson(Array.take(newest, 2))}`,
				)
				const hand = yield* ownHand(seat.page)
				assert.deepEqual(hand, totals[seat.id], `seat ${seat.id}'s own grants at step ${step}`)
				const counts = yield* cardCounts(seat.page)

				for (const id of Record.keys(totals))
					assert.equal(
						counts[id],
						sum(Array.map(resources, r => totals[id][r])),
						`seat ${seat.id}'s tab counts seat ${id}'s cards at step ${step}`,
					)
			}

			if (input !== "keyboard" && step === 1)
				assert.equal(piecesOf(page, actor.id).roads.length, 1, "a double click places one road")

			yield* record("placement", { count, input, step, seat: actor.id, target, label })
		}

		yield* assertPrivate(seats)
		const host = seats[0].page

		for (const seat of seats) {
			const said = yield* status(seat.page)
			assert.equal(
				said,
				seat === first
					? "Your turn: roll the dice"
					: `${nameOf(seat.page, first.id)} is about to roll`,
			)
			const targets = yield* p(() => seat.page.locator("#board-targets button").count())
			assert.equal(targets, 0)
			const rolls = yield* p(() => seat.page.locator("#roll").count())
			assert.equal(
				rolls,
				seat === first ? 1 : 0,
				`only seat ${first.id} may roll, in tab ${seat.id}`,
			)

			for (const { id, supply } of viewOf(seat.page).seats)
				assert.deepEqual(supply, { settlements: 3, roads: 13, cities: 4 }, `seat ${id}'s pieces`)

			const log = yield* logOf(seat.page)
			assert.doesNotMatch(Array.join(log, "\n"), places, "the log names no place")
		}

		yield* p(() =>
			host.screenshot({ path: `${evidence}/setup-complete-${count}.png`, fullPage: true }),
		)
		process.stdout.write(`PASS ${count}-seat setup by ${input}, one cookie jar per seat\n`)
	})

/** An id of the board's, or its name for one, which no line of the log may hold. */
const places = /[veh]:-?\d|vertex|edge|hex|\b[VE]\d/i

/** Every line of the tab's game log, oldest first. */
const logOf = page =>
	Effect.map(
		p(() => page.locator("#game-log p").allTextContents()),
		Array.reverse,
	)

const diceSum = page =>
	Effect.map(
		p(() => page.locator("[data-slot=dice]").getAttribute("aria-label")),
		label => sum(Array.map(Array.fromIterable(label.matchAll(/\d/g)), match => Number(match[0]))),
	)

/** Rolls, and says what the dice showed. */
const rollDice = page =>
	Effect.gen(function* () {
		yield* act(page, () => page.locator("#roll").click())

		return yield* diceSum(page)
	})

const endTurn = page => act(page, () => page.locator("#end-turn").click())

/** The seats whose tabs ask them to discard, in roster order. */
const owingIn = seats =>
	Effect.gen(function* () {
		yield* sync(seats)

		return yield* Effect.filter(
			seats,
			seat =>
				Effect.map(
					p(() => seat.page.locator("#discard-hand").count()),
					count => count > 0,
				),
			{ concurrency: 1 },
		)
	})

/** The buttons to press for what the seat owes, one press a card, its largest holdings first. */
const owedPicks = ({ page }) => {
	const { hand } = viewOf(page).own
	const { required } = viewOf(page).turn

	const most = Array.sort(resources, (a, b) =>
		hand[a] === hand[b] ? 0 : hand[a] > hand[b] ? -1 : 1,
	)

	return Array.take(
		Array.flatMap(most, resource => Array.replicate(`discard-${resource}`, hand[resource])),
		required,
	)
}

const discardFrom = seat =>
	Effect.gen(function* () {
		const { page } = seat

		const picks = owedPicks(seat)

		for (const id of picks) yield* p(() => page.locator(`#${id}`).click())

		// With all picked, every card is disabled. A right click still takes one back.
		const last = page.locator(`#${Option.getOrThrow(Array.last(picks))}`)
		yield* p(() =>
			page.locator(`#${Option.getOrThrow(Array.last(picks))}[data-disabled]`).waitFor(),
		)
		// Forced, since Playwright waits for a disabled button to be enabled.
		yield* p(() => last.click({ button: "right", force: true }))
		yield* p(() => page.locator("#discard-cards[data-disabled]").waitFor())
		yield* p(() => last.click())
		yield* act(page, () => page.locator("#discard-cards").click())
		yield* record("discard", { seat: seat.id })
	})

/** Every owing tab discards, the later roster seat first; the others keep theirs open meanwhile. */
const discardAll = seats =>
	Effect.gen(function* () {
		for (;;) {
			const owing = yield* owingIn(seats)

			if (owing.length === 0) return
			const seat = owing[owing.length - 1]

			if (owing.length > 1)
				yield* record("discard-later-first", {
					seat: seat.id,
					owing: Array.map(owing, ({ id }) => id),
				})
			yield* discardFrom(seat)
		}
	})

const moveRobber = (page, input) =>
	Effect.gen(function* () {
		const targets = yield* targetsOf(page)
		const index = yield* Random.nextIntBetween(0, targets.length - 1)
		const { id: target, label } = targets[index]
		assert.match(label, /^Robber: /)

		if (input === "keyboard") {
			yield* waitFocus(page, "board-targets")
			yield* tabTo(page, `target-${target}`)
			yield* act(page, () => page.keyboard.press("Enter"))
		} else yield* clickBoard(page, target)

		const victims = page.locator("[id^=victim-]")
		const choices = yield* p(() => victims.count())

		if (choices > 0) yield* act(page, () => victims.first().click())

		yield* record("robber", { target, label })
	})

const findSeven = (seats, count) =>
	Effect.gen(function* () {
		for (let turns = 0; turns < 80; turns++) {
			const actor = yield* actorOf(seats)
			const page = actor.page
			const before = yield* cardCounts(page)
			const rolled = yield* rollDice(page)
			yield* record("roll", { seat: actor.id, rolled })

			if (rolled === 7) {
				const after = yield* cardCounts(page)
				assert.deepEqual(after, before, "a seven pays no one")
				yield* discardAll(seats)
				yield* moveRobber(page, count === 3 ? "canvas" : "keyboard")
				yield* p(() => page.locator("#end-turn").waitFor())
				const rerolls = yield* p(() => page.locator("#roll").count())
				assert.equal(rerolls, 0, "a seven resolves without a reroll")
				yield* assertPrivate(seats)
				yield* p(() => page.screenshot({ path: `${evidence}/seven-${count}.png`, fullPage: true }))

				if (browserName === "chromium" && count === 4) yield* nothingTouches(actor)
				yield* endTurn(page)
				process.stdout.write(
					`PASS ${count}-seat seven: discards in each owing tab, ${count === 3 ? "canvas" : "keyboard"} robber, victim, next roll\n`,
				)

				return
			}

			yield* endTurn(page)
			yield* sync(seats)
		}

		assert.fail("no seven within 80 real rolls")
	})

/** The same view with the most a table can hold: full hands, every count in two digits, an award at the top, and names as long as `named` lets them be. */
const crowded = (frame, { named, rolling }) => {
	const { view } = frame.stage
	const mine = view.own.id
	const top = ids[(ids.indexOf(mine) + 2) % 4]

	return {
		...frame,
		...(named && {
			bots: [],
			absent: Array.filter(ids, id => id !== mine),
			profiles: Array.map(ids, seat => ({
				seat,
				name: Str.slice(0, 64)(Str.repeat(3)("Wilhelmina Featherstonehaugh ")),
				avatar: { _tag: "None" },
				guest: false,
			})),
		}),
		stage: {
			...frame.stage,
			view: {
				...view,
				...(rolling && {
					phase: { kind: "awaiting-roll", seat: mine },
					turn: {
						kind: "awaiting-roll",
						roll: { kind: "roll", expected: view.turn.endTurn.expected },
						plays: [],
					},
				}),
				own: { ...view.own, hand: Record.map(empty(), () => 5) },
				seats: Array.map(view.seats, seat => ({
					...seat,
					handCount: seat.id === mine ? 25 : 19,
					developmentCount: seat.id === mine ? 0 : 5,
					roadLength: 15,
					playedKnights: 14,
					points: 12,
					longestRoad: seat.id === top,
					largestArmy: seat.id === top,
					supply: { settlements: 5, roads: 15, cities: 4 },
				})),
			},
		},
	}
}

/** Everything that lies on the table around the board, by what a failure calls it. */
const onTable = {
	"your place": "[data-slot=seat-summary]:not([data-place])",
	"the left player": "[data-slot=seat-summary][data-place=west]",
	"the top player": "[data-slot=seat-summary][data-place=north]",
	"the right player": "[data-slot=seat-summary][data-place=east]",
	"the dice": "[data-slot=dice-spot]",
	"the bank": "[data-slot=bank]",
	"the corner": "[data-slot=corner]",
	"your hand": "[data-slot=hand]",
	"your pieces": "[aria-label='Pieces and prices']",
}

/** The box of each thing in sight within `selector`: its buttons, its awards, and whatever holds nothing else. */
const boxesIn = (page, selector) =>
	p(() =>
		page.locator(selector).evaluate(place => {
			const boxes = []

			const parts = place.querySelectorAll(
				"button, [data-award=won], [data-slot=dice], :not(svg *):not(:has(*))",
			)

			for (const part of place.matches("button") === true ? [place] : parts) {
				const { left, right, top, bottom, width } = part.getBoundingClientRect()
				const seen = part.checkVisibility({ visibilityProperty: true, opacityProperty: true })

				// What only a screen reader reads is a pixel wide.
				if (seen === true && width > 2) boxes.push({ left, right, top, bottom })
			}

			return boxes
		}),
	)

const distance = (a, b) =>
	Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom)

/** What lies less than `least` pixels from something else on the table, or outside the window. */
const touching = (page, { width, height, least, onTable: lying }) =>
	Effect.gen(function* () {
		const found = []
		const before = []

		for (const [name, selector] of Record.toEntries(lying)) {
			const boxes = yield* boxesIn(page, selector)
			assert.ok(boxes.length > 0, `${name} is on the table`)

			if (
				Array.some(
					boxes,
					box => box.left < 0 || box.top < 0 || box.right > width || box.bottom > height,
				)
			)
				found.push(`${name} leaves the window`)

			for (const other of before)
				if (Array.some(boxes, a => Array.some(other.boxes, b => distance(a, b) < least)))
					found.push(`${name} touches ${other.name}`)

			before.push({ name, boxes })
		}

		return found
	})

/**
 * Nothing on the table touches at any size the player may choose, in the least window that offers it. The layout
 * depends on the window and the scale alone,  * depends on the window and the scale alone, so a larger window has more room. A second tab of the seat in turn
 * shows the room's own view with the most it can hold, before its roll and after.
 */
const nothingTouches = ({ context, page: own }) =>
	Effect.gen(function* () {
		assert.equal(viewOf(own).turn.kind, "actions", "the seat may trade and end its turn")

		for (const state of [
			{ named: false, rolling: false },
			{ named: true, rolling: false },
			{ named: true, rolling: true },
		]) {
			const name = `${state.named ? "long" : "short"}-${state.rolling ? "roll" : "trade"}`
			const page = yield* p(() => context.newPage())
			yield* p(() =>
				page.routeWebSocket(/\/api\/rooms\//, socket => {
					const room = socket.connectToServer()
					room.onMessage(message => {
						const frame = decode(String(message))
						socket.send(
							frame.kind === "snapshot" && frame.stage.kind === "playing"
								? toJson(crowded(frame, state))
								: message,
						)
					})
				}),
			)
			// A choice stands in a window too small for it, which draws the largest step it has room for.
			yield* p(() => page.addInitScript(() => localStorage.setItem("settle:scale", '"2.5"')))
			yield* p(() => page.goto(own.url()))
			yield* p(() => page.locator(state.rolling ? "#roll" : "#end-turn").waitFor())
			yield* p(() =>
				page.addStyleTag({
					content:
						"*, ::before, ::after { transition: none !important; animation: none !important }",
				}),
			)

			for (const step of ScaleStep.literals) {
				const [width, height = 620] = Array.map(
					Array.fromIterable(Str.matchAll(/>= ([\d.]+)px/g)(fitsQuery(step))),
					match => Math.ceil(Number(match[1])),
				)

				yield* p(() => page.setViewportSize({ width, height }))
				yield* p(() =>
					page.waitForFunction(
						scale => document.documentElement.style.getPropertyValue("--scale") === scale,
						String(factorOf(step)),
					),
				)

				const found = yield* touching(page, {
					width,
					height,
					least: 4 * factorOf(step),
					// The button that rolls holds the dice. The one that ends the turn stands on its own.
					onTable: state.rolling ? onTable : { ...onTable, "End turn": "#end-turn" },
				})

				yield* p(() => page.screenshot({ path: `${evidence}/size-${step}-${name}.png` }))
				assert.deepEqual(found, [], `nothing touches at ${step} in ${width} by ${height}, ${name}`)
			}

			yield* p(() => page.evaluate(() => localStorage.removeItem("settle:scale")))
			yield* p(() => page.close())
		}

		process.stdout.write(
			`PASS sizes: nothing touches at ${Array.join(ScaleStep.literals, ", ")} in the least window of each\n`,
		)
	})

const setupJourney = browser =>
	Effect.gen(function* () {
		for (const [count, input] of [
			[4, "keyboard"],
			[3, "pointer"],
		]) {
			const seats = yield* openRoom(browser, count)
			yield* placeSetup(seats, count, input)
			yield* findSeven(seats, count)

			if (count === 3) {
				const host = seats[0].page

				for (const [width, height] of [
					[390, 844],
					[360, 740],
				]) {
					yield* p(() => host.setViewportSize({ width, height }))
					yield* p(() => host.locator('[data-slot="board"]').scrollIntoViewIfNeeded())

					const fits = yield* p(() =>
						host.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
					)

					assert.equal(fits, true, `the room fits a ${width}px viewport`)
					yield* p(() =>
						host.screenshot({ path: `${evidence}/mobile-${width}.png`, fullPage: true }),
					)
				}

				process.stdout.write("PASS 390px and 360px layouts\n")
			}

			yield* closeRoom(seats)
		}
	})

/** A settlement label's production weight plus its resource variety. */
const pips = label =>
	sum(
		Array.map(
			Array.fromIterable(label.matchAll(/(forest|pasture|fields|hills|mountains) (\d+)/g)),
			match => 6 - Math.abs(7 - Number(match[2])),
		),
	) +
	new Set(
		Array.map(
			Array.fromIterable(label.matchAll(/(forest|pasture|fields|hills|mountains)/g)),
			match => match[1],
		),
	).size

const bestTarget = page =>
	Effect.map(targetsOf(page), targets =>
		Array.reduce(Array.drop(targets, 1), Array.getUnsafe(targets, 0), (best, target) =>
			pips(target.label) > pips(best.label) ? target : best,
		),
	)

/** Places one piece of the setup on the best place offered. */
const placeBest = seat =>
	Effect.gen(function* () {
		const target = yield* bestTarget(seat.page)
		yield* clickBoard(seat.page, target.id)
		yield* record("placement", { seat: seat.id, target: target.id, label: target.label })
	})

/** How many places the room lets this seat build a piece on now. */
const buildsOf = (page, kind) => {
	const { turn } = viewOf(page)

	return turn.kind === "actions"
		? Array.filter(turn.builds, ({ target }) => target.kind === kind).length
		: 0
}

const supplyOf = (page, id) =>
	Option.getOrThrow(Array.findFirst(viewOf(page).seats, seat => seat.id === id)).supply

const won = seats =>
	Effect.gen(function* () {
		const texts = yield* p(() =>
			Promise.all(Array.map(seats, ({ page }) => page.locator("#turn-status").textContent())),
		)

		return Array.some(texts, text => / won with /.test(text))
	})

const freeRoads = (page, tally) =>
	Effect.gen(function* () {
		for (let i = 0; i < 2; i++) {
			const text = yield* status(page)

			if (text !== "Place a free road") return
			const [{ id }] = yield* targetsOf(page)
			yield* clickBoard(page, id)
			tally.freeRoads++
		}
	})

/** How many development cards the tab lists as its own, ready or bought this turn. */
const handSize = page =>
	Effect.map(
		p(() => page.locator("[data-slot=development-cards] li").allTextContents()),
		rows => sum(Array.map(rows, row => Number(/×(\d+)/.exec(row)?.[1] ?? 1))),
	)

/** Asks in one query: a clock may take the button away between two. */
const usable = button =>
	Effect.map(
		p(() => button.and(button.page().locator(":not([data-disabled])")).count()),
		count => count > 0,
	)

const isOwnActions = text => Str.startsWith("Your turn: build")(text)

/** Picks resources for an open Monopoly or Year of Plenty until the last one plays it. */
const chooseResources = (page, press) =>
	Effect.gen(function* () {
		const wanted = page.locator("[id^=choose-]:not(#choose-cancel, [data-disabled])").first()

		const asked = yield* p(() => page.locator("#card-choice h2").textContent())

		// A Year of Plenty takes two cards, and only the second one plays it.
		if (Str.startsWith("Take two cards")(asked)) yield* p(() => press(wanted))
		yield* act(page, () => press(wanted))
	})

/** Puts an open card back with Escape, and waits until it has gone, as a player would before the next key. */
const putCardBack = page =>
	Effect.gen(function* () {
		yield* p(() => page.keyboard.press("Escape"))
		yield* p(() => page.locator("#card-reader").waitFor({ state: "detached" }))
	})

/** Presses a card in the hand by its right side: in a full hand the left lies under the card before it. */
const pressHeld = held =>
	Effect.gen(function* () {
		const { width, height } = yield* p(() => held.boundingBox())
		yield* p(() => held.click({ position: { x: width - 14, y: height / 2 } }))
	})

const playCard = (seat, tally) =>
	Effect.gen(function* () {
		const page = seat.page

		for (const card of ["knight", "road-building", "monopoly", "year-of-plenty"]) {
			const held = page.locator(`#card-${card}`)

			if (!(yield* usable(held))) continue
			yield* pressHeld(held)
			const play = page.locator(`#play-${card}`)

			if (!(yield* usable(play))) {
				yield* putCardBack(page)
				continue
			}

			if (card === "monopoly" || card === "year-of-plenty") {
				yield* p(() => play.click())
				yield* chooseResources(page, button => button.click())
			} else yield* act(page, () => play.click())

			yield* record("play", { seat: seat.id, card })
			tally.plays.push(card)

			// A Knight that wins the game (Largest Army) leaves no robber to move.
			if (card === "knight" && !(yield* won([seat]))) yield* moveRobber(page, "canvas")

			if (card === "road-building") yield* freeRoads(page, tally)

			return
		}
	})

/**
 * What the seat saves for next: a settlement where one fits, else a city on a settlement it owns, else a card.
 * Once the deck is empty it saves for a road to a new settlement, or a table of cities would never finish.
 */
const goalFor = (supply, settlementTargets, deckPile) => {
	if (supply.settlements > 0 && settlementTargets > 0) return costs.settlement

	if (supply.cities > 0 && supply.settlements < 5) return costs.city

	return deckPile === 0 && supply.settlements > 0 && supply.roads > 0
		? costs.road
		: costs.development
}

/** Opens the trade builder and enters `give` and `get`, one press for each card. */
const enterTrade = (page, opener, give, get) =>
	Effect.gen(function* () {
		yield* p(() => page.locator(opener).click())
		yield* waitFocus(page, "trade-builder")

		for (const [side, cards] of [
			["give", give],
			["get", get],
		])
			for (const [resource, count] of Record.toEntries(cards))
				for (let card = 0; card < count; card++)
					yield* p(() => page.locator(`#trade-${side}-${resource}`).click())
	})

/** The resource on one side of an exchange for one card. */
const only = cards => Option.getOrThrow(Array.findFirst(resources, r => cards[r] > 0))

const exchange = (page, hand, goal) =>
	Effect.gen(function* () {
		const { turn } = viewOf(page)

		if (turn.kind !== "actions") return false
		const missing = Array.filter(resources, r => hand[r] < goal[r])

		const choice = Array.findFirst(turn.maritime, ({ terms }) => {
			const give = only(terms.give)

			return missing.includes(only(terms.receive)) && hand[give] - goal[give] >= turn.rates[give]
		})

		if (Option.isNone(choice)) return false
		const give = only(choice.value.terms.give)
		const receive = only(choice.value.terms.receive)
		const rate = turn.rates[give]

		yield* enterTrade(page, "#trade-open", { [give]: rate }, { [receive]: 1 })
		yield* act(page, () => page.locator("#trade-bank").click())
		yield* record("exchange", { give, receive, rate })

		return true
	})

const build = (page, kind, tally, seat) =>
	Effect.gen(function* () {
		yield* p(() => page.locator(`#build-${kind}`).click())
		const targets = yield* targetsOf(page)
		const road = yield* Random.nextIntBetween(0, Math.min(1, targets.length - 1))
		const { id } = kind === "road" ? targets[road] : yield* bestTarget(page)
		yield* clickBoard(page, id)
		tally.builds[kind]++
		yield* record("build", { seat, kind, target: id })
	})

const actions = (seat, tally) =>
	Effect.gen(function* () {
		const page = seat.page

		for (let i = 0; i < 16; i++) {
			const text = yield* status(page)

			if (!isOwnActions(text)) return
			const hand = yield* ownHand(page)
			const supply = supplyOf(page, seat.id)

			if (affords(hand, costs.city) && supply.cities > 0 && buildsOf(page, "city") > 0) {
				yield* build(page, "city", tally, seat.id)
				continue
			}

			const settlementTargets = supply.settlements > 0 ? buildsOf(page, "settlement") : 0

			if (affords(hand, costs.settlement) && settlementTargets > 0) {
				yield* build(page, "settlement", tally, seat.id)
				continue
			}

			if (
				affords(hand, costs.road) &&
				settlementTargets === 0 &&
				supply.settlements > 0 &&
				supply.roads > 0 &&
				buildsOf(page, "road") > 0
			) {
				yield* build(page, "road", tally, seat.id)
				continue
			}

			const buy = page.locator("#buy-development")

			if (affords(hand, costs.development) && !affords(hand, costs.city) && (yield* usable(buy))) {
				yield* act(page, () => buy.click())
				tally.purchases++
				yield* record("purchase", { seat: seat.id })
				continue
			}

			const exchanged = yield* exchange(
				page,
				hand,
				goalFor(supply, settlementTargets, viewOf(page).piles.development),
			)

			if (exchanged) {
				tally.exchanges++
				continue
			}

			return
		}
	})

const newTally = () => ({
	turns: 0,
	sevens: 0,
	exchanges: 0,
	purchases: 0,
	freeRoads: 0,
	plays: [],
	builds: { road: 0, settlement: 0, city: 0 },
})

/** The player's policy after its roll: a card, then builds, purchases and exchanges, then End turn. True once the game is won. */
const finishTurn = (seats, actor, tally) =>
	Effect.gen(function* () {
		const { page } = actor

		const text = yield* status(page)

		if (isOwnActions(text)) yield* playCard(actor, tally)

		if (yield* won(seats)) return true
		yield* actions(actor, tally)

		if (yield* won(seats)) return true
		yield* endTurn(page)

		return false
	})

/** Fewer than the usual ten: a game is then about half as long, and still ends the same way. */
const pointsToWin = 7

/** The host plays again, which takes every tab to the lobby of one new room, by the same names and rules. */
const playAgain = seats =>
	Effect.gen(function* () {
		const [host, ...guests] = seats
		const before = host.page.url()
		const names = Array.map(seats, ({ page, id }) => nameOf(page, id))

		for (const { page, id } of guests) {
			const buttons = yield* p(() => page.locator("#play-again").count())
			assert.equal(buttons, 0, `tab ${id} cannot play again by itself`)
			yield* p(() => page.locator("#next-game").waitFor())
		}

		// A tab that goes home is out of the room, so the next game does not take it along.
		const out = yield* p(() => guests[0].page.context().newPage())
		yield* p(() => out.goto(before))
		yield* p(() => out.locator("#go-home").click())
		yield* p(() => out.waitForURL(url => url.pathname === "/"))
		yield* p(() => out.locator("#create-room").waitFor())

		yield* p(() => host.page.locator("#play-again").click())
		yield* p(() => host.page.waitForURL(url => url.href !== before && /\/r\/\w+$/.test(url.href)))
		const link = host.page.url()

		for (const [index, { page, id }] of seats.entries()) {
			yield* p(() => page.waitForURL(link))
			yield* until(`tab ${id} sees everyone in the new lobby`, () => {
				const { stage, profiles } = lastFrame(page)
				const seated = Array.map(profiles, ({ name }) => name)

				return stage.kind === "lobby" && Array.every(names, name => seated.includes(name))
			})
			yield* p(() => page.getByText(`You are ${names[index]}`).waitFor({ state: "attached" }))
			const focus = yield* focusOf(page)
			assert.equal(focus, "#status-banner", `tab ${id} has the focus in the lobby`)
			yield* p(() =>
				page
					.locator(`#points-to-win-name + [data-slot=setting]:text-is("${pointsToWin} points")`)
					.waitFor(),
			)
			yield* p(() => page.screenshot({ path: `${evidence}/game-again-${id}.png`, fullPage: true }))
		}

		assert.equal(new URL(out.url()).pathname, "/", "the tab that went home stays there")
		yield* p(() => out.close())
		process.stdout.write("PASS the host plays again, and every tab is in the new lobby\n")
	})

const gameJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3, seats => choosePoints(seats, pointsToWin))

		for (let step = 0; step < 12; step++) {
			const actor = yield* actorOf(seats)
			yield* placeBest(actor)
			yield* sync(seats)
		}

		yield* p(() => seats[0].page.screenshot({ path: `${evidence}/game-setup.png`, fullPage: true }))

		const tally = newTally()

		for (; tally.turns < 400; tally.turns++) {
			yield* sync(seats)

			if (yield* won(seats)) break
			const actor = yield* actorOf(seats)
			const page = actor.page
			const rolls = yield* p(() => page.locator("#roll").count())

			if (rolls > 0) {
				const rolled = yield* rollDice(page)
				yield* record("roll", { turn: tally.turns, seat: actor.id, rolled })

				if (rolled === 7) {
					tally.sevens++
					yield* discardAll(seats)
					yield* moveRobber(page, "canvas")
				}
			}

			if (yield* finishTurn(seats, actor, tally)) break

			if (tally.turns % 10 === 0) {
				yield* sync(seats)
				yield* assertPrivate(seats)
				yield* p(() =>
					seats[0].page.screenshot({
						path: `${evidence}/game-turn-${tally.turns}.png`,
						fullPage: true,
					}),
				)
			}
		}

		yield* sync(seats)
		const finished = yield* won(seats)
		assert.ok(finished, `a seat reaches ${pointsToWin} within 400 turns: ${toJson(tally)}`)
		const { seat: winner, total } = Option.getOrThrow(Option.fromNullishOr(wonBy(seats[0].page)))
		// One action gives three points at most, so a game that went on to ten did not use the host's number.
		assert.ok(total >= pointsToWin && total < 10, `the game ends at ${pointsToWin}, not ${total}`)

		for (const seat of seats) {
			const shown = yield* status(seat.page)
			const who = seat.id === winner ? "You" : nameOf(seat.page, winner)
			assert.ok(
				Str.startsWith(`${who} won with ${total} points`)(shown),
				`tab ${seat.id} shows the winner: ${shown}`,
			)

			if (seat.id === winner) yield* waitFocus(seat.page, "turn-status")

			const controls = yield* p(() =>
				seat.page.locator("#roll, #end-turn, #trade-open, [id^=build-]").count(),
			)

			assert.equal(controls, 0, `tab ${seat.id} has no turn controls after the win`)
			const targets = yield* p(() => seat.page.locator("#board-targets button").count())
			assert.equal(targets, 0)
			const score = yield* p(() => seat.page.locator("[data-slot=score] li").allTextContents())
			assert.equal(score.length, 3, "the final score lists every seat")
			assert.ok(score[0].startsWith(who), "the winner is first")
			const log = yield* logOf(seat.page)
			assert.doesNotMatch(Array.join(log, "\n"), places, "the log names no place")
			yield* p(() =>
				seat.page.screenshot({ path: `${evidence}/game-won-${seat.id}.png`, fullPage: true }),
			)
		}

		yield* assertPrivate(seats)
		yield* record("won", { winner, total, ...tally })
		process.stdout.write(
			`PASS 3-seat game to a win in ${tally.turns + 1} turns: seat ${winner} with ${total} ${toJson(tally)}\n`,
		)
		yield* playAgain(seats)
		yield* closeRoom(seats)
	})

/** Who won and with how much, as the room told the tab. Frames hold an encoded Option. */
const wonBy = page => viewOf(page).winner.value

/** The focused element as a player would name it: its id, else its tag and text. */
const focusOf = page =>
	p(() =>
		page.evaluate(() => {
			const element = document.activeElement ?? document.body

			// oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
			const text = String(element.textContent).trim()

			// oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
			return element.id === "" ? `${element.tagName.toLowerCase()}:${text}` : `#${element.id}`
		}),
	)

const recordFocus = (seats, step) =>
	Effect.gen(function* () {
		const focus = {}

		for (const seat of seats) focus[seat.id] = yield* focusOf(seat.page)
		yield* record("focus", { step, focus })

		return focus
	})

/** Tabs to the Game Log button, as a player who has read it leaves the focus there. */
const parkFocus = page => tabTo(page, "game-log-open")

/** A seat as the subject of a line in the log of `reader`'s tab. */
const said = (reader, id) => (reader.id === id ? "You" : nameOf(reader.page, id))

/**
 * Waits until each tab's newest lines, one or two for one action, hold the line `lineFor`
 * gives that tab, records each tab's whole log, and returns those lines.
 */
const logged = (seats, event, lineFor) =>
	Effect.gen(function* () {
		const lines = {}

		for (const seat of seats) {
			const pattern = new RegExp(`^${lineFor(seat)}$`)
			yield* p(() =>
				seat.page.waitForFunction(source => {
					const [first, second] = document.querySelectorAll("#game-log p")

					return (
						new RegExp(source).test(String(first?.textContent)) ||
						new RegExp(source).test(String(second?.textContent))
					)
				}, pattern.source),
			)
			const log = yield* logOf(seat.page)
			lines[seat.id] = Option.getOrThrow(Array.findLast(log, line => pattern.test(line)))
			assert.doesNotMatch(Array.join(log, "\n"), places, "the log names no place")
			yield* record("log", { event, seat: seat.id, line: lines[seat.id], log })
		}

		return lines
	})

/** Sends an open-table offer of one card for one, or for `asks`, from `from`'s tab. */
const sendOffer = (from, _to, give, receive, asks = 1) =>
	Effect.gen(function* () {
		yield* enterTrade(from.page, "#trade-open", { [give]: 1 }, { [receive]: asks })
		yield* act(from.page, () => from.page.locator("#trade-offer").click())
	})

const proposeTrade = (from, to, give, receive) =>
	Effect.gen(function* () {
		yield* sendOffer(from, to.id, give, receive)
		yield* p(() => to.page.locator("#trade-close-recipient").waitFor())
		yield* sync([from, to])
	})

const most = hand =>
	Array.reduce(resources, "lumber", (best, resource) =>
		hand[resource] > hand[best] ? resource : best,
	)

/** Drags a sheet down by its top edge, which is where a mouse holds it, and lets go. */
const dragDown = (page, sheet) =>
	Effect.gen(function* () {
		const { x, y, width } = yield* p(() => page.locator(sheet).boundingBox())
		const middle = x + width / 2

		yield* p(() => page.mouse.move(middle, y + 5))
		yield* p(() => page.mouse.down())
		yield* p(() => page.mouse.move(middle, y + 205, { steps: 8 }))
		yield* p(() => page.mouse.up())
	})

/** Proposes from the actor to the next seat four times: declined and then cancelled, each by a drag, countered, and accepted. */
const offerLogs = (seats, actor) =>
	Effect.gen(function* () {
		const to = Option.getOrThrow(
			Array.findFirst(seats, seat => seat.id === ids[(ids.indexOf(actor.id) + 1) % seats.length]),
		)

		const mine = yield* ownHand(actor.page)
		const give = most(mine)
		const theirs = yield* ownHand(to.page)
		const receive = most({ ...theirs, [give]: -1 })
		const outcomes = {}

		const bystander = Option.getOrThrow(
			Array.findFirst(seats, seat => seat !== actor && seat !== to),
		)

		const before = yield* recordFocus(seats, "before the offers")
		outcomes.focus = [before]

		yield* proposeTrade(actor, to, give, receive)
		outcomes.offered = yield* logged(
			seats,
			"offered",
			seat => `${said(seat, actor.id)} offered 1 ${give} for 1 ${receive}`,
		)
		yield* dragDown(to.page, "[data-slot=trade-slip]")
		yield* p(() => to.page.locator("[data-slot=trade-slip]").waitFor({ state: "hidden" }))
		outcomes.declined = yield* logged(seats, "declined", seat => `${said(seat, to.id)} declined`)
		yield* act(actor.page, () => actor.page.locator("#trade-close-proposer").click())
		yield* sync(seats)

		yield* proposeTrade(actor, to, give, receive)
		yield* dragDown(actor.page, "[data-slot=own-offer]")
		yield* p(() => actor.page.locator("[data-slot=own-offer]").waitFor({ state: "hidden" }))
		outcomes.cancelled = yield* logged(
			seats,
			"cancelled",
			seat => `${said(seat, actor.id)} cancelled the offer`,
		)
		yield* sync(seats)

		// The counter opens on the offer's own terms, so sending it at once counters with the same trade.
		yield* proposeTrade(actor, to, give, receive)
		yield* p(() => to.page.locator("#trade-counter").click())
		yield* act(to.page, () => to.page.locator("#trade-send-counter").click())
		outcomes.countered = yield* logged(
			seats,
			"countered",
			seat => `${said(seat, to.id)} countered: 1 ${give} for 1 ${receive}`,
		)
		yield* sync(seats)
		yield* act(actor.page, () => actor.page.locator("#trade-close-proposer").click())
		yield* sync(seats)

		yield* proposeTrade(actor, to, give, receive)
		yield* waitFocus(to.page, "trade-close-recipient")
		const reached = yield* recordFocus(seats, "offer reached its recipient")
		outcomes.focus.push(reached)
		assert.equal(
			reached[bystander.id],
			"#trade-close-recipient",
			`seat ${bystander.id} is asked too: an offer is open to every other seat`,
		)
		yield* act(to.page, () => to.page.locator("#trade-accept").click())
		outcomes.accepted = yield* logged(
			seats,
			"accepted",
			seat => `${said(seat, to.id)} accepted the offer`,
		)
		yield* act(actor.page, () => actor.page.locator(`#trade-confirm-${to.id}`).click())
		yield* sync(seats)
		const paid = yield* ownHand(actor.page)
		assert.equal(paid[give], mine[give] - 1, "the accepted trade took the card offered")
		assert.equal(paid[receive], mine[receive] + 1, "the accepted trade paid the card asked")
		const after = yield* recordFocus(seats, "after the offers")
		outcomes.focus.push(after)

		return outcomes
	})

/** Rolls by keyboard; on a seven owing discards, discards and moves the robber by keyboard, recording focus at each step. */
const keyboardSeven = (seats, actor) =>
	Effect.gen(function* () {
		const page = actor.page
		const counts = yield* cardCounts(page)
		const bystanders = Array.filter(seats, seat => seat !== actor && counts[seat.id] <= 7)

		const parked = {}

		for (const seat of bystanders) {
			yield* parkFocus(seat.page)
			parked[seat.id] = yield* focusOf(seat.page)
		}

		yield* tabTo(page, "roll")
		yield* recordFocus(seats, "before roll")
		yield* act(page, () => page.keyboard.press("Enter"))
		const rolled = yield* diceSum(page)
		yield* record("roll", { seat: actor.id, rolled })

		if (rolled !== 7 || (yield* owingIn(seats)).length === 0) return { rolled, proven: false }
		const sevenFocus = yield* recordFocus(seats, "after the seven")
		const steps = [sevenFocus]

		for (;;) {
			const owing = yield* owingIn(seats)

			if (owing.length === 0) break

			const seat = owing[owing.length - 1]
			yield* waitFocus(seat.page, "discard-hand")
			// The game waits for these cards, so the sheet that asks for them cannot be put away.
			yield* p(() => seat.page.keyboard.press("Escape"))
			yield* waitFocus(seat.page, "discard-hand")
			const owes = yield* recordFocus(seats, `seat ${seat.id} owes a discard`)
			steps.push(owes)

			const picks = owedPicks(seat)

			// From left to right, so Tab need not go round the page. In Firefox it comes back in at the last
			// text box it was in, on any page, and only Shift+Tab reaches the ones before.
			const inOrder = Array.flatMap(resources, resource =>
				Array.filter(picks, id => id === `discard-${resource}`),
			)

			for (const id of inOrder) {
				// One stop for each kind of card, where the arrows step it.
				yield* tabTo(seat.page, `${id}-count`)
				yield* p(() => seat.page.keyboard.press("ArrowUp"))
			}

			yield* tabTo(seat.page, "discard-cards")
			yield* act(seat.page, () => seat.page.keyboard.press("Enter"))
			yield* sync(seats)
			const discarded = yield* recordFocus(seats, `seat ${seat.id} discarded`)
			steps.push(discarded)
		}

		yield* waitFocus(page, "board-targets")
		const reached = yield* recordFocus(seats, "robber decision reached the roller")
		steps.push(reached)

		for (const seat of bystanders)
			assert.equal(reached[seat.id], parked[seat.id], `seat ${seat.id} keeps its focus`)

		yield* p(() => page.keyboard.press("Tab"))
		const first = yield* focusOf(page)
		assert.match(first, /^#target-h:/, "Tab reaches the first place for the robber")
		yield* act(page, () => page.keyboard.press("Enter"))
		const moved = yield* recordFocus(seats, "robber moved")
		steps.push(moved)
		const victims = yield* p(() => page.locator("#victim-0").count())

		if (victims > 0) {
			yield* waitFocus(page, "victim-0")
			yield* act(page, () => page.keyboard.press("Enter"))
			const chosen = yield* recordFocus(seats, "victim chosen")
			steps.push(chosen)
		}

		yield* p(() => page.screenshot({ path: `${evidence}/parity-seven.png`, fullPage: true }))

		return { rolled, proven: true, steps }
	})

/** Whether the tab may play a Year of Plenty now, read from the card itself. */
const plentyReady = page =>
	Effect.gen(function* () {
		const held = page.locator("#card-year-of-plenty")

		if (!(yield* usable(held))) return false
		yield* pressHeld(held)
		const ready = yield* usable(page.locator("#play-year-of-plenty"))
		yield* putCardBack(page)

		return ready
	})

/** Plays a ready Year of Plenty by keyboard: choose, cancel with Escape, choose again, play. */
const keyboardPlenty = (seats, actor) =>
	Effect.gen(function* () {
		const page = actor.page

		/** Opens the card, then presses the Play button in it. */
		const openChoice = Effect.gen(function* () {
			yield* p(() => page.keyboard.press("Enter"))
			yield* waitFocus(page, "card-reader")
			yield* tabTo(page, "play-year-of-plenty")
			yield* p(() => page.keyboard.press("Enter"))
			yield* waitFocus(page, "card-choice")
		})

		yield* tabTo(page, "card-year-of-plenty")
		yield* openChoice
		const chose = yield* recordFocus(seats, "chose year-of-plenty")
		yield* p(() => page.keyboard.press("Escape"))
		yield* waitFocus(page, "card-year-of-plenty")
		const cancelled = yield* recordFocus(seats, "cancelled the choice")
		yield* openChoice
		const again = yield* recordFocus(seats, "chose again")
		yield* p(() => page.keyboard.press("Tab"))
		yield* chooseResources(page, () => page.keyboard.press("Enter"))
		const played = yield* recordFocus(seats, "played")
		yield* p(() => page.screenshot({ path: `${evidence}/parity-plenty.png`, fullPage: true }))

		return { chose, cancelled, again, played }
	})

/** Chooses a piece by keyboard, sees its places, and takes the choice back with Escape. */
const keyboardPiece = page =>
	Effect.gen(function* () {
		const piece = Array.findFirst(["road", "settlement", "city"], kind => buildsOf(page, kind) > 0)

		if (Option.isNone(piece)) return false
		const button = `build-${piece.value}`

		yield* tabTo(page, button)
		yield* p(() => page.keyboard.press("Enter"))
		yield* waitFocus(page, "board-targets")
		const offered = (yield* targetsOf(page)).length
		assert.equal(offered, buildsOf(page, piece.value), "the board offers every legal place")
		yield* p(() => page.keyboard.press("Escape"))
		yield* waitFocus(page, button)
		const marks = yield* p(() => page.locator("#board-targets").getAttribute("data-marks"))
		assert.equal(marks, "hover", "Escape takes the marks away")

		return true
	})

/** A bought card, as only its buyer's log names it. */
const cardNames = /Knight|Road Building|Year of Plenty|Monopoly|Victory Point/

/** Opens a long log, which must not lengthen the page, and pins it, which keeps it open through Escape, until the window is a phone's. */
const pinsLog = page =>
	Effect.gen(function* () {
		const height = () => page.evaluate(() => document.documentElement.scrollHeight)
		const list = page.locator("[data-slot=game-log]")
		const pin = page.locator("#game-log-pin")
		const volume = () => page.locator("#sound-open [data-slot=volume]").textContent()

		const closed = yield* p(height)
		yield* p(() => page.locator("#game-log-open").click())
		yield* p(() => list.waitFor())
		const opened = yield* p(height)
		assert.equal(opened, closed, "the open log does not lengthen the page")

		yield* p(() => pin.click())
		const pressed = yield* p(() => pin.getAttribute("aria-pressed"))
		assert.equal(pressed, "true", "the log is pinned")
		yield* p(() => page.keyboard.press("Escape"))

		const loud = yield* p(volume)
		yield* p(() => list.focus())
		yield* p(() => page.keyboard.press("ArrowDown"))
		yield* p(() =>
			page.waitForFunction(() => document.querySelector("[data-slot=game-log]").scrollTop > 0),
		)
		const kept = yield* p(volume)
		assert.equal(kept, loud, "the arrows scroll the focused log")

		const desktop = page.viewportSize()
		yield* p(() => page.setViewportSize({ width: 390, height: 844 }))
		yield* p(() => pin.waitFor({ state: "hidden" }))
		yield* p(() =>
			page.waitForFunction(
				() => document.querySelector("#game-log-pin").getAttribute("aria-pressed") === "false",
			),
		)
		yield* p(() => page.keyboard.press("Escape"))
		yield* p(() => list.waitFor({ state: "detached" }))
		yield* p(() => page.setViewportSize(desktop))

		return true
	})

const parityJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3)

		for (let step = 0; step < 12; step++) {
			const actor = yield* actorOf(seats)
			yield* placeBest(actor)
			yield* sync(seats)
		}

		const proof = {
			seven: Option.none(),
			offers: Option.none(),
			plenty: Option.none(),
			exchange: Option.none(),
			purchase: Option.none(),
			piece: false,
			log: false,
		}

		for (let turn = 0; turn < 400; turn++) {
			if (
				Option.isSome(proof.seven) &&
				Option.isSome(proof.offers) &&
				Option.isSome(proof.plenty) &&
				Option.isSome(proof.exchange) &&
				Option.isSome(proof.purchase) &&
				proof.piece &&
				proof.log
			)
				break

			yield* sync(seats)

			if (yield* won(seats)) break
			const actor = yield* actorOf(seats)
			const page = actor.page
			const lines = yield* p(() => page.locator("#game-log p").count())

			if (!proof.log && lines >= 40) proof.log = yield* pinsLog(page)
			const rolls = yield* p(() => page.locator("#roll").count())

			if (rolls > 0) {
				const seven = Option.isNone(proof.seven)
					? yield* keyboardSeven(seats, actor)
					: { rolled: yield* rollDice(page), proven: false, steps: [] }

				if (seven.proven) proof.seven = Option.some(seven.steps)
				else if (seven.rolled === 7) {
					yield* discardAll(seats)
					yield* moveRobber(page, "canvas")
				}
			}

			// Hands stay large until the seven with discards has been proven.
			if (Option.isNone(proof.seven)) {
				yield* endTurn(page)
				continue
			}

			if (!proof.piece) proof.piece = yield* keyboardPiece(page)

			if (Option.isNone(proof.offers)) {
				const next = Option.getOrThrow(
					Array.findFirst(
						seats,
						seat => seat.id === ids[(ids.indexOf(actor.id) + 1) % seats.length],
					),
				)

				yield* sync(seats)
				const mine = yield* ownHand(page)
				const theirs = yield* ownHand(next.page)

				if (
					sum(Record.values(mine)) > 0 &&
					Array.some(resources, r => r !== most(mine) && theirs[r] > 0)
				) {
					const offers = yield* offerLogs(seats, actor)
					proof.offers = Option.some(offers)
				}
			}

			if (Option.isNone(proof.plenty) && (yield* plentyReady(page))) {
				const plenty = yield* keyboardPlenty(seats, actor)
				proof.plenty = Option.some(plenty)
				yield* logged(seats, "played", seat => `${said(seat, actor.id)} played Year of Plenty`)
			}

			for (let i = 0; i < 8; i++) {
				const hand = yield* ownHand(page)
				const buy = page.locator("#buy-development")

				if (affords(hand, costs.development) && (yield* usable(buy))) {
					yield* sync(seats)
					const held = yield* Effect.forEach(seats, seat => handSize(seat.page), { concurrency: 1 })
					yield* act(page, () => buy.click())

					const bought = yield* logged(seats, "purchase", seat =>
						seat === actor
							? `You bought (a )?(${cardNames.source})`
							: `${nameOf(seat.page, actor.id)} bought a development card`,
					)

					proof.purchase = Option.some(bought)

					for (const [index, seat] of seats.entries()) {
						const size = yield* handSize(seat.page)
						assert.equal(
							size,
							Array.getUnsafe(held, index) + (seat === actor ? 1 : 0),
							`seat ${seat.id} lists the purchase only in the buyer's own hand`,
						)

						const log = yield* logOf(seat.page)

						// A card shows its name to the others once it is played, and never when it is bought.
						assert.doesNotMatch(
							Array.join(
								Array.filter(log, line => !/ played |^You bought /.test(line)),
								"\n",
							),
							cardNames,
						)
					}

					continue
				}

				if (!(yield* exchange(page, hand, costs.development))) break

				const traded = yield* logged(
					seats,
					"exchange",
					seat => `${said(seat, actor.id)} traded \\d \\w+ for 1 \\w+ with the bank`,
				)

				proof.exchange = Option.some(traded)
			}

			const ready = yield* status(page)

			if (isOwnActions(ready)) {
				const kept = yield* handSize(page)
				yield* endTurn(page)
				const after = yield* handSize(page)
				assert.equal(after, kept, `seat ${actor.id} lists its hand after its turn`)
			}
		}

		yield* assertPrivate(seats)
		assert.ok(Option.isSome(proof.seven), "a seven with discards was resolved by keyboard")
		assert.ok(
			Option.isSome(proof.offers),
			"declined, cancelled, countered and accepted offers were logged",
		)
		assert.ok(Option.isSome(proof.plenty), "a Year of Plenty was played by keyboard")
		assert.ok(Option.isSome(proof.exchange), "an exchange was logged")
		assert.ok(Option.isSome(proof.purchase), "a purchase was logged, and named only to its buyer")
		assert.ok(proof.piece, "a piece was chosen and put back by keyboard")
		assert.ok(proof.log, "a long log was opened and pinned")
		process.stdout.write("PASS parity: keyboard focus and every tab's log\n")
		yield* closeRoom(seats)
	})

const clockText = page => p(() => page.locator("#clock-status").textContent())

/** Waits until the text of `selector` in `page` matches `source`. */
const shows = (page, selector, source, timeout = 60000) =>
	Effect.tryPromise(() =>
		page.waitForFunction(
			([selector, source]) =>
				new RegExp(source).test(String(document.querySelector(selector)?.textContent ?? "")),
			[selector, source],
			{ timeout },
		),
	).pipe(
		// A missed wait says what the page showed instead, and its game log.
		Effect.catch(error =>
			Effect.gen(function* () {
				const text = yield* p(() => page.locator(selector).textContent())
				const log = yield* logOf(page)

				return yield* Effect.die(
					new Error(
						`${selector} never matched /${source}/; it reads: ${text}; log: ${Array.join(log, " | ")}`,
						{ cause: error },
					),
				)
			}),
		),
	)

/**
 * Waits for a log line matching `source` that is not in `before`, a log read
 * earlier. The log keeps its last fifty lines, so the lines `before` still holds
 * are the longest run that ends it and starts the current log.
 */
const logShows = (page, source, timeout = 60000, before = []) =>
	Effect.gen(function* () {
		yield* p(() =>
			page.waitForFunction(
				({ source, before }) => {
					const log = []

					// The page lists the newest line first.
					for (const line of document.querySelectorAll("#game-log p"))
						log.unshift(String(line.textContent))
					let kept = Math.min(before.length, log.length)

					// oxlint-disable-next-line effecttsgo/prefer-effect-array -- Runs in the page, where effect is not loaded.
					while (kept > 0 && before.slice(-kept).join("\n") !== log.slice(0, kept).join("\n"))
						kept--

					for (const line of log.slice(kept)) if (new RegExp(source).test(line)) return true

					return false
				},
				{ source, before },
				{ timeout },
			),
		)
		const log = yield* logOf(page)

		return Option.getOrThrow(Array.findLast(log, line => new RegExp(source).test(line)))
	})

const secondsIn = text =>
	Option.match(Str.match(/^(\d+)s$/)(text), {
		onNone: () => -1,
		onSome: match => Number(match[1]),
	})

const pause = millis => Effect.sleep(`${millis} millis`)

/**
 * Places the seat's piece on the open target nearest the middle of the board. A
 * settlement there touches a producing hex, so each player starts with cards.
 * The first target listed could be the desert's outer corner, which gives none.
 */
const placeCentral = page =>
	Effect.gen(function* () {
		let best = ""
		let nearest = Infinity

		for (const { id } of yield* targetsOf(page)) {
			let distance = 0

			// A lattice step across is the square root of three times a step down.
			for (const [, x, y] of id.matchAll(/v:(-?\d+):(-?\d+)/g))
				distance += 3 * Number(x) ** 2 + Number(y) ** 2

			if (distance < nearest) {
				best = id
				nearest = distance
			}
		}

		yield* clickBoard(page, best)
	})

/** Waits until the tab says `said` is happening, with a running countdown, and returns the time left. */
const counts = (page, said) =>
	Effect.gen(function* () {
		yield* shows(page, "#turn-status", said)
		yield* shows(page, "#clock-status", "^\\d+s$")

		return yield* clockText(page)
	})

/** Every seat has placed: the first roll is due. */
const isPlaced = text => /roll the dice|is about to roll/.test(text)

/**
 * Seats A, B and C here are the first, second and third to play, whichever colors they hold.
 * Seat B joins and never acts again: the room's clocks play for it. Seats A
 * and C play quickly but never discard, move the robber, or steal, so those
 * clocks run out too. Needs the stack started with a short clock scale, such
 * as `SETTLE_CLOCK_SCALE=0.2`.
 */
const clocksJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3)
		const [a, b, c] = yield* inTurnOrder(seats)
		const blue = nameOf(a.page, b.id)
		const orange = nameOf(a.page, c.id)
		const proof = {}

		// The countdown counts down in the idle tab too.
		const first = yield* counts(b.page, `^${nameOf(b.page, a.id)} is placing a settlement$`)
		yield* pause(2200)
		const later = yield* clockText(b.page)
		assert.ok(secondsIn(later) < secondsIn(first), `the countdown runs: ${first} then ${later}`)
		proof.countdown = { first, later }
		yield* record("clock", { seat: b.id, first, later })
		yield* p(() => b.page.screenshot({ path: `${evidence}/clocks-countdown.png`, fullPage: true }))

		// Placement: seat B's first turn runs out, and the bot places that turn and the next.
		for (;;) {
			const text = yield* status(a.page)

			if (isPlaced(text)) break
			const actor = yield* actorOf(seats)

			if (actor === b) {
				const clock = yield* clockText(a.page)
				yield* record("waiting", { seat: b.id, status: text, clock })
				yield* p(() =>
					a.page.waitForFunction(
						before => document.querySelector("#turn-status")?.textContent !== before,
						text,
						{ timeout: 120000 },
					),
				)
			} else yield* placeCentral(actor.page)
		}

		yield* sync([a, c])
		const bPieces = piecesOf(a.page, b.id)
		assert.deepEqual(
			[bPieces.settlements.length, bPieces.roads.length],
			[2, 2],
			"the room placed seat B's pieces",
		)
		proof.placement = bPieces
		yield* record("placed-for-idle-seat", { pieces: bPieces })

		// Seat B's placement clock running out with nothing done marked it absent: its tab was
		// disconnected for inactivity and the bot placed its second turn. It joins again for the
		// clocks below.
		yield* tagShows(a.page, b.id, "Away")
		proof.placementAway = yield* logShows(a.page, `^${blue} became inactive; a bot plays for now$`)
		yield* shows(
			b.page,
			"#status-banner [data-slot=connection]",
			"^Disconnected for inactivity\\.$",
		)
		yield* p(() => b.page.locator("#rejoin-room").click())
		yield* shows(b.page, "#status-banner [data-slot=connection]", "^Connected\\.$", 30000)
		proof.placementBack = yield* logShows(a.page, `^${blue} came back$`)
		yield* record("placement-absent", { away: proof.placementAway, back: proof.placementBack })

		// Seat A rolls, offers idle seat B a trade, and the offer's clock cancels it.
		yield* act(a.page, () => a.page.locator("#roll").click())
		yield* shows(a.page, "#turn-status", "^Your turn: build", 30000)
		const hand = yield* ownHand(a.page)
		const give = most(hand)
		yield* sendOffer(a, b.id, give, give === "ore" ? "grain" : "ore")
		yield* counts(b.page, `^${nameOf(b.page, a.id)} offers a trade$`)
		proof.trade = yield* logShows(a.page, "^The offer ran out of time$")
		yield* logShows(b.page, "^The offer ran out of time$")
		yield* record("trade-expired", { line: proof.trade })
		yield* p(() => a.page.screenshot({ path: `${evidence}/clocks-trade.png`, fullPage: true }))

		if (yield* usable(a.page.locator("#end-turn"))) yield* endTurn(a.page)

		// Seat B's turn: the room rolls for it, then ends the turn. One idle turn since it joined
		// again leaves its tab connected.
		proof.roll = yield* logShows(a.page, `^${blue} rolled \\d+ \\(ran out of time\\)$`)
		proof.turnClock = yield* counts(a.page, `^${blue} `)
		proof.ended = yield* logShows(a.page, `^${blue} ran out of time$`, 120000)
		// Seat C's roll clock is short at this scale; its turn may already have begun.
		yield* counts(a.page, `^${orange} `)
		yield* shows(b.page, "#status-banner [data-slot=connection]", "^Connected\\.$")
		yield* record("idle-turn", proof)

		// Seats A and C roll and end turns at once and never discard; a seven's discard window
		// then runs out for every seat still owing.
		const started = yield* Clock.currentTimeMillis
		let windowClock = ""
		let discard = Option.none()

		while (Option.isNone(discard)) {
			const now = yield* Clock.currentTimeMillis
			assert.ok(now - started < 15 * 60000, "an expired discard within 15 minutes")
			const log = yield* logOf(a.page)

			// Seats A and C never discard, so theirs ran out.
			const line = Array.findLast(log, line =>
				new RegExp(`^(You|${orange}) discarded (a card|\\d+ cards) \\(ran out of time\\)$`).test(
					line,
				),
			)

			if (Option.isSome(line)) {
				discard = line
				break
			}

			const clock = yield* clockText(a.page)

			const text = yield* status(a.page)

			if (/^Discard| must discard$/.test(text) && clock !== "") windowClock = clock
			// Seat B goes absent in time, and its bot may win first. Then no seven can come.
			assert.doesNotMatch(text, / won with /, "the game ended before a discard expired; run again")
			const active = yield* activeSeat(a.page)
			const actor = Array.findFirst([a, c], seat => seat.id === active)

			if (Option.isSome(actor)) {
				const page = actor.value.page
				const roll = page.locator("#roll")

				if (yield* usable(roll)) {
					yield* p(() => roll.click({ timeout: 2000 })).pipe(
						Effect.timeout("5 seconds"),
						Effect.ignore,
					)
					continue
				}

				const end = page.locator("#end-turn")

				const current = yield* status(page)

				if (isOwnActions(current) && (yield* usable(end))) {
					yield* p(() => end.click({ timeout: 2000 })).pipe(
						Effect.timeout("5 seconds"),
						Effect.ignore,
					)
					continue
				}
			}

			yield* pause(100)
		}

		proof.discard = Option.getOrThrow(discard)
		assert.match(windowClock, /^\d+s$/, "the discard window showed its clock")
		proof.windowClock = windowClock
		yield* record("discard-expired", { line: proof.discard, clock: windowClock })
		yield* p(() => a.page.screenshot({ path: `${evidence}/clocks-discard.png`, fullPage: true }))

		yield* assertPrivate(seats)

		for (const seat of seats)
			yield* record("final-log", { seat: seat.id, log: yield* logOf(seat.page) })

		process.stdout.write(
			`PASS clocks: idle seat B placed and disconnected as absent, then rolled and ended for by the room while connected; offer expired; discard expired (${proof.discard})\n`,
		)
		yield* closeRoom(seats)
	})

/**
 * Plays a present seat's turn at once: rolls unless its roll clock already
 * rolled for it, waits out any robber or victim clock, and ends the turn.
 */
const quickTurn = seat =>
	Effect.gen(function* () {
		const page = seat.page
		const roll = page.locator("#roll")
		yield* p(() => roll.or(page.locator("#end-turn")).first().waitFor({ timeout: 60000 }))

		if (yield* usable(roll)) yield* act(page, () => roll.click())
		yield* endTurnOf(seat)
	})

const endTurnOf = seat =>
	Effect.gen(function* () {
		const page = seat.page
		yield* shows(page, "#turn-status", "^Your turn: build", 30000)
		yield* endTurn(page)
	})

/**
 * Seats A, B and C here are the first, second and third to play, whichever colors they hold.
 * Seat B does nothing for two turns: after the first its tab stays connected,
 * and after the second the room disconnects it for inactivity, the tab does not reconnect on its own, and the bot plays seat
 * B's later decisions as soon as they arrive, including a reply to an offer.
 * Seat B then joins again and plays its next turn itself on normal clocks.
 * Needs the stack started with a short clock scale, such as
 * `SETTLE_CLOCK_SCALE=0.2` (2 s roll and offer clocks, and bot pauses of 0.15 to 0.3 s).
 */
const absentJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3)
		const [a, b, c] = yield* inTurnOrder(seats)
		const blue = nameOf(a.page, b.id)
		const orange = nameOf(a.page, c.id)
		const proof = {}
		let sockets = 0
		b.page.on("websocket", () => sockets++)

		// Every seat places at once.
		for (;;) {
			const text = yield* status(a.page)

			if (isPlaced(text)) break
			const actor = yield* actorOf(seats)
			yield* placeCentral(actor.page)
		}

		// Seat A plays its turn; seat B then idles through its roll and its turn, and stays connected.
		yield* quickTurn(a)
		yield* counts(a.page, `^${blue} is about to roll$`)
		yield* logShows(a.page, `^${blue} ran out of time$`, 120000)
		yield* shows(b.page, "#status-banner [data-slot=connection]", "^Connected\\.$")

		// Seat B idles through its next turn too.
		yield* quickTurn(c)
		yield* quickTurn(a)
		yield* counts(a.page, `^${blue} is about to roll$`)
		yield* shows(
			b.page,
			"#status-banner [data-slot=connection]",
			"^Disconnected for inactivity\\.$",
			120000,
		)
		const disconnected = yield* Clock.currentTimeMillis
		proof.notice = yield* p(() => b.page.locator("#status-banner [data-slot=notice]").textContent())
		assert.match(proof.notice, /^You were disconnected for inactivity/)
		const joinLabel = yield* p(() => b.page.locator("#rejoin-room").textContent())
		const reconnects = yield* p(() => b.page.locator("#reconnect").count())
		assert.equal(joinLabel, "Join again")
		assert.equal(reconnects, 0, "no Reconnect now")
		yield* p(() =>
			b.page.screenshot({ path: `${evidence}/absent-disconnected.png`, fullPage: true }),
		)

		proof.away = yield* logShows(a.page, `^${blue} became inactive; a bot plays for now$`)
		yield* tagShows(a.page, b.id, "Away")
		yield* tagShows(c.page, b.id, "Away")
		yield* record("absent", { notice: proof.notice, away: proof.away })

		// Seat B's turn ended with it; seat C plays its own.
		yield* shows(a.page, "#turn-status", `^${orange}`, 30000)
		yield* quickTurn(c)

		// Seat A offers absent seat B a trade on each turn it can, and the bot declines it at once.
		const tradeClock = 2000
		const rollClock = 2000

		let offered = false

		for (let round = 0; round < 4 && !offered; round++) {
			const roll = a.page.locator("#roll")
			yield* p(() => roll.waitFor({ timeout: 60000 }))
			yield* act(a.page, () => roll.click())
			yield* shows(a.page, "#turn-status", "^Your turn: build", 30000)
			const hand = yield* ownHand(a.page)

			if (sum(Record.values(hand)) > 0) {
				const give = most(hand)
				const earlier = yield* logOf(a.page)
				yield* enterTrade(
					a.page,
					"#trade-open",
					{ [give]: 1 },
					{ [give === "ore" ? "grain" : "ore"]: 1 },
				)
				const sent = yield* Clock.currentTimeMillis
				yield* p(() => a.page.locator("#trade-offer").click())
				offered = true
				proof.declined = yield* logShows(
					a.page,
					`^${blue} declined \\(played by a bot\\)$`,
					60000,
					earlier,
				)
				const declined = yield* Clock.currentTimeMillis
				proof.declineMillis = declined - sent
				assert.ok(
					proof.declineMillis < tradeClock,
					`declined in ${proof.declineMillis} ms, before the ${tradeClock} ms offer clock`,
				)
				yield* p(() =>
					a.page.screenshot({ path: `${evidence}/absent-declined.png`, fullPage: true }),
				)
			}

			// The offer is still open to seat C, so seat A takes it back unless its clock closed it.
			yield* p(() => a.page.locator("#trade-close-proposer").click({ timeout: 1000 })).pipe(
				Effect.catchDefect(() => Effect.void),
			)
			yield* shows(a.page, "#turn-status", "^Your turn: build", 30000)

			// Seat A ends its turn; the bot rolls for absent seat B at once, not after B's roll clock.
			// Lines from an earlier round do not count.
			const earlier = yield* logOf(a.page)
			const ended = yield* Clock.currentTimeMillis
			yield* endTurnOf(a)

			const rolled = yield* logShows(
				a.page,
				`^${blue} rolled \\d+ \\(played by a bot\\)$`,
				30000,
				earlier,
			)

			const playedAt = yield* Clock.currentTimeMillis
			proof.rollMillis = playedAt - ended
			assert.ok(
				proof.rollMillis < rollClock,
				`absent seat B rolled ${proof.rollMillis} ms after its turn arrived, before its ${rollClock} ms clock (${String(rolled)})`,
			)
			yield* shows(a.page, "#turn-status", `^${orange} `, 30000)

			if (!offered) yield* quickTurn(c)
		}

		assert.ok(offered, "seat A held a card to offer within four turns")
		yield* record("bot-played-absent-seat", proof)

		// Seat B's tab never reconnected on its own while it was away, past several backoff delays.
		yield* pause(3000)
		assert.equal(sockets, 0, "seat B's tab opened no socket after the inactivity close")
		const stillOff = yield* Clock.currentTimeMillis

		const connection = yield* p(() =>
			b.page.locator("#status-banner [data-slot=connection]").textContent(),
		)

		assert.equal(connection, "Disconnected for inactivity.")
		proof.idleMillis = stillOff - disconnected

		// Seat B joins again: the seat is back for every tab, with normal clocks.
		yield* p(() => b.page.locator("#rejoin-room").click())
		yield* shows(b.page, "#status-banner [data-slot=connection]", "^Connected\\.$")
		proof.joined = yield* logShows(a.page, `^${blue} came back$`)
		yield* tagShows(a.page, b.id, "")
		// Long enough for a second one to open, and for Playwright to report the first.
		yield* pause(1000)
		assert.equal(sockets, 1, "Join again opened exactly one socket")

		// Seats C and A play their turns; seat B's roll then runs B's own clock, and B plays it itself.
		yield* quickTurn(c)
		yield* quickTurn(a)
		proof.clock = yield* counts(a.page, `^${blue} is about to roll$`)
		yield* quickTurn(b)
		yield* shows(a.page, "#turn-status", `^${orange} is about to roll$`)

		// The log keeps fifty lines; check those after the rejoin, if it is still among them.
		const log = yield* logOf(a.page)
		const joinedAt = Array.findLastIndex(log, line => line === `${blue} came back`)

		const after = Option.match(joinedAt, {
			onNone: () => log,
			onSome: index => log.slice(index + 1),
		})

		yield* record("after-rejoin", { log })
		assert.ok(
			!Array.some(after, line => new RegExp(`^${blue} .*\\(played by a bot\\)$`).test(line)),
			"no bot move for seat B after it joined again",
		)
		assert.ok(
			Array.some(after, line => line.startsWith(`${blue} rolled `)),
			"seat B rolled for itself",
		)
		yield* p(() => b.page.screenshot({ path: `${evidence}/absent-rejoined.png`, fullPage: true }))

		yield* assertPrivate(seats)

		for (const seat of seats)
			yield* record("final-log", { seat: seat.id, log: yield* logOf(seat.page) })

		yield* record("absent-proof", proof)
		process.stdout.write(
			`PASS absent: seat B disconnected for inactivity and stayed off; the bot declined an offer in ${proof.declineMillis} ms and rolled for B ${proof.rollMillis} ms after its turn arrived; B joined again and played its own turn (${proof.clock})\n`,
		)
		yield* closeRoom(seats)
	})

/** Waits until the lobby shows each chair as `rows` says, such as `{ B: "Blue bot" }`. */
const lobbyShows = (page, rows) =>
	Effect.gen(function* () {
		for (const [id, row] of Record.toEntries(rows)) yield* shows(page, `#seat-${id}`, `^${row}`)
	})

/** What the player must do next, once the bots have moved: place, discard, answer an offer, roll, or nothing after a win. */
const nextDecision = page =>
	p(() =>
		page
			.waitForFunction(
				() => {
					if (/ won with /.test(String(document.querySelector("#turn-status")?.textContent)))
						return "won"

					for (const [decision, control] of [
						["roll", "#roll:not([data-disabled])"],
						["discard", "#discard-hand button:not([data-disabled])"],
						["offer", "#trade-close-recipient:not([data-disabled])"],
						["place", "#board-targets button"],
					])
						if (
							document.querySelectorAll(control).length > 0 &&
							// An answered offer stays on the table until its player closes it.
							(decision !== "offer" ||
								document.querySelector("[data-slot=trade-status]")?.textContent === "Waiting")
						)
							return decision

					return false
				},
				"",
				{ timeout: 120000 },
			)
			.then(handle => handle.jsonValue()),
	)

/** The last offer the log names from another seat: who made it, and its terms. */
const offerIn = page =>
	Effect.map(logOf(page), log => {
		const [, from, terms] = Option.getOrThrowWith(
			Array.findLast(
				Array.map(log, Str.match(/^(Red|Blue|Orange|White) offered (.+)$/)),
				Option.isSome,
			),
			() => new Error(`no offer in the log: ${toJson(log)}`),
		).value

		return { from, terms }
	})

/**
 * Answers a bot's offer to seat A. It declines the second one it could take and accepts every
 * other, so a game with two such offers shows both answers.
 */
const answerOffer = (player, trades) =>
	Effect.gen(function* () {
		const { page } = player
		const { from, terms } = yield* offerIn(page)
		yield* waitFocus(page, "trade-close-recipient")
		const affordable = (yield* p(() => page.locator("#trade-accept").count())) > 0

		if (trades.offered++ === 0)
			yield* p(() => page.screenshot({ path: `${evidence}/solo-bot-offer.png` }))

		const accept = affordable && (trades.accepted !== 1 || trades.declined > 0)
		const before = yield* logOf(page)
		yield* act(page, () =>
			page.locator(accept ? "#trade-accept" : "#trade-close-recipient").click(),
		)

		const line = yield* logShows(
			page,
			accept ? "^You accepted the offer$" : "^You declined$",
			20000,
			before,
		)

		// The first answers prove a decline only when the player could have accepted.
		if (accept) trades.accepted++
		else if (affordable) trades.declined++
		yield* record("bot offer", { from, terms, affordable, accept, line })
	})

/**
 * Seat A's offer on its own turn, open to both bots: first one no bot takes, asking three cards for
 * one, then one for one, a turn at a time, until a bot has accepted.
 */
const offerToBots = (player, turn, trades) =>
	Effect.gen(function* () {
		const { page } = player
		const hand = yield* ownHand(page)
		const give = most(hand)

		if (hand[give] === 0 || (trades.refused > 0 && trades.taken > 0)) return
		const asks = trades.refused === 0 ? 3 : 1
		const wanted = Array.filter(resources, resource => resource !== give)
		const receive = wanted[turn % wanted.length]
		const terms = `1 ${give} for ${asks} ${receive}`
		const before = yield* logOf(page)
		yield* sendOffer(player, "", give, receive, asks)
		yield* logShows(page, `^You offered ${terms}$`, 20000, before)
		yield* p(() =>
			page.waitForFunction(() => {
				for (const answer of document.querySelectorAll("[data-slot=trade-response]"))
					if (/ is thinking\b/.test(String(answer.textContent))) return false

				return true
			}),
		)
		const confirm = page.locator("[id^=trade-confirm-]:not([data-disabled])").first()
		const taken = (yield* p(() => confirm.count())) > 0
		assert.ok(asks === 1 || !taken, "no bot gives three cards for one")
		trades[taken ? "taken" : "refused"]++

		if (taken) {
			yield* p(() => page.screenshot({ path: `${evidence}/solo-offer-accepted.png` }))
			yield* act(page, () => confirm.click())
		} else if (yield* usable(page.locator("#trade-close-proposer")))
			yield* act(page, () => page.locator("#trade-close-proposer").click())

		yield* record("player offer", { terms, taken })
		yield* shows(page, "#turn-status", "^Your turn: build", 20000)
	})

/**
 * One player, one tab, against two bots, from an empty page to a winner. The
 * tab's clocks run, so the stack's scale must leave this runner time to act:
 * 0.5 does, and halves the bots' pauses.
 */
const soloJourney = browser =>
	Effect.gen(function* () {
		const context = yield* newPlayer(browser, {
			viewport: { width: 1280, height: 800 },
			video: "solo",
		})

		const tabs = []
		const sockets = []
		const frames = []
		context.on("page", page => tabs.push(page))
		const page = yield* p(() => context.newPage())
		page.setDefaultTimeout(20000)
		page.on("pageerror", error => errors.push(`A: ${error.message}`))
		track(page)
		page.on("websocket", socket => {
			if (!isRoom(socket)) return
			sockets.push(socket)
			socket.on("framereceived", ({ payload }) => frames.push(String(payload)))
		})
		const player = { id: "A", page }
		const seats = [player]

		yield* p(() => page.goto(`${origin}/`))
		yield* p(() => page.locator("#create-room").click())
		yield* p(() => page.waitForURL(/\/r\/[a-z0-9]+$/))
		yield* record("room", { invite: page.url(), seats: 1, bots: 2 })
		yield* lobbyShows(page, { B: "Empty chair", C: "Empty chair" })
		const [second, third] = [colorOf(page, "B"), colorOf(page, "C")]
		const addBot = page.locator("#add-bot")
		yield* p(() => addBot.click())
		yield* lobbyShows(page, { B: `${second} bot`, C: "Empty chair" })
		yield* p(() => addBot.click())
		yield* lobbyShows(page, { B: `${second} bot`, C: `${third} bot` })
		yield* p(() => page.screenshot({ path: `${evidence}/solo-lobby.png`, fullPage: true }))

		// The host takes a bot out, then puts one back in the gap it left.
		yield* p(() => page.getByRole("button", { name: `Remove ${second}`, exact: true }).click())
		yield* lobbyShows(page, { B: "Empty chair", C: `${third} bot` })
		yield* p(() => addBot.click())
		yield* lobbyShows(page, {
			A: "You are [A-Z][a-z]+#\\d{4}, change your name host",
			B: `${second} bot`,
			C: `${third} bot`,
			D: "Empty chair",
		})
		yield* p(() =>
			page.getByRole("button", { name: "Start game with 3 players", exact: true }).click(),
		)
		yield* p(() => page.locator('[data-slot="board"]').waitFor())

		for (let placed = 0; placed < 4; placed++) {
			const decision = yield* nextDecision(page)
			assert.equal(decision, "place", "the player places its own four pieces")
			yield* placeBest(player)
		}

		const tally = newTally()
		const trades = { offered: 0, accepted: 0, declined: 0, taken: 0, refused: 0 }

		// The player's own turns; the bots take two more for each.
		for (; tally.turns < 200;) {
			const decision = yield* nextDecision(page)

			if (decision === "won") break

			if (decision === "discard") {
				yield* discardFrom(player)
				continue
			}

			if (decision === "offer") {
				yield* answerOffer(player, trades)
				continue
			}

			assert.equal(decision, "roll")
			tally.turns++
			const rolled = yield* rollDice(page)
			yield* record("roll", { turn: tally.turns, seat: "A", rolled })

			if (rolled === 7) {
				tally.sevens++

				if ((yield* p(() => page.locator("#discard-hand").count())) > 0) yield* discardFrom(player)
				yield* moveRobber(page, "canvas")
			}

			yield* offerToBots(player, tally.turns, trades)

			if (tally.turns === 10)
				yield* p(() => page.screenshot({ path: `${evidence}/solo-mid-game.png`, fullPage: true }))

			if (yield* finishTurn(seats, player, tally)) break
		}

		const announcement = yield* status(page)
		yield* p(() => page.screenshot({ path: `${evidence}/solo-won.png`, fullPage: true }))
		assert.match(
			announcement,
			/^(You|Red|Blue|Orange|White) won with /,
			`no winner: ${toJson(tally)}`,
		)
		assert.ok(tally.turns > 10, "the game was long enough for its mid-game screenshot")
		yield* record("trades", trades)
		assert.ok(trades.refused > 0, "a bot declined the player's offer")
		assert.ok(trades.taken > 0, "a bot accepted the player's offer")
		assert.ok(trades.offered > 0, "a bot offered the player a trade")

		const tags = yield* tagsOf(page)

		assert.deepEqual(tags, { A: "You", B: "Bot", C: "Bot" })
		const supply = {}

		for (const bot of ["B", "C"]) {
			supply[bot] = supplyOf(page, bot)
			const { settlements, roads, cities } = supply[bot]

			// Placement alone leaves 3 settlements, 13 roads and 4 cities.
			assert.ok(
				settlements < 3 || roads < 13 || cities < 4,
				`bot ${bot} built after placement: ${toJson(supply[bot])}`,
			)
		}

		// One tab, on one connection that never closed: the seat was never disconnected for inactivity.
		assert.equal(browser.contexts().length, 1, "one browser context")
		assert.equal(tabs.length, 1, "one tab ever opened")
		assert.equal(sockets.length, 1, "one room socket ever opened")
		assert.equal(sockets[0].isClosed(), false, "the room socket never closed")
		const connection = yield* p(() => page.locator("#status-banner").textContent())
		assert.match(connection, /^Connected\./)

		const views = Array.filter(frames, Str.includes('"kind":"snapshot"'))
		assert.ok(views.length > 100, "the runner read the room's frames")

		for (const frame of views) {
			assert.ok(Str.includes('"absent":[]')(frame), "no seat was ever absent")
			assert.ok(!Str.includes('"auto":true')(frame), "no clock ever ran out on the player")
		}

		yield* assertPrivate(seats)
		yield* record("won", { announcement, supply, views: views.length, ...tally })
		process.stdout.write(
			`PASS solo game against two bots, won after ${tally.turns} of the player's turns, with ${trades.offered} offers from bots: ${announcement}\n`,
		)
		yield* p(() => context.close())
	})

/** A new tab of `context`, with the views the room sends it. */
const openTab = context =>
	Effect.gen(function* () {
		const page = yield* p(() => context.newPage())
		const views = []
		page.setDefaultTimeout(20000)
		page.on("pageerror", error => errors.push(`A: ${error.message}`))
		track(page)
		page.on("websocket", socket => {
			if (!isRoom(socket)) return
			socket.on("framereceived", ({ payload }) => {
				const frame = decode(String(payload))

				if (frame.kind === "snapshot") views.push(frame)
			})
		})

		return { page, views }
	})

/** A player's own browser with one tab, on the page of a room it just created. */
const hostRoom = (browser, name) =>
	Effect.gen(function* () {
		const context = yield* newPlayer(browser, {
			viewport: { width: 1280, height: 900 },
			video: name,
		})

		const tab = yield* openTab(context)
		const { page } = tab
		yield* p(() => page.goto(`${origin}/`))
		yield* p(() => page.locator("#create-room").click())
		yield* p(() => page.waitForURL(/\/r\/[a-z0-9]+$/))
		yield* lobbyShows(page, { A: "You are [A-Z][a-z]+#\\d{4}, change your name host" })

		return { ...tab, context, invite: page.url() }
	})

/** The time the player's own clock has left in `frame`. */
const leftIn = frame => frame.clocks[0].timer.left

/** A game of one player against two bots that the player, seat A, goes first in. */
const hostGoesFirst = browser =>
	Effect.gen(function* () {
		// The room draws who goes first, so this can take a few rooms.
		for (let room = 0; room < 40; room++) {
			const lobby = yield* hostRoom(browser, "pause")
			yield* record("room", { invite: lobby.invite, seats: 1, bots: 2 })

			for (const id of ["B", "C"]) {
				yield* p(() => lobby.page.locator("#add-bot").click())
				yield* lobbyShows(lobby.page, { [id]: `${colorOf(lobby.page, id)} bot` })
			}

			yield* p(() =>
				lobby.page.getByRole("button", { name: "Start game with 3 players", exact: true }).click(),
			)
			yield* p(() => lobby.page.locator('[data-slot="board"]').waitFor())

			const opening = Option.getOrThrow(
				Array.findFirst(lobby.views, ({ stage }) => stage.kind === "setup"),
			)

			if (opening.stage.view.progress.seat === "A") return lobby
			yield* p(() => lobby.context.close())
		}

		assert.fail("the host never went first in 40 rooms")
	})

/**
 * One player against two bots closes the only tab, first while a bot is
 * placing and then on the player's own clock. Nothing moves while it is
 * closed, and a new tab of the same browser finds the same decision with the
 * time it had left. Run it with a scale of 2, so the bots pause a second and
 * the tab closes between two of their moves.
 */
const pauseJourney = browser =>
	Effect.gen(function* () {
		const lobby = yield* hostGoesFirst(browser)
		const { context, invite } = lobby
		const gone = 12000

		yield* placeCentral(lobby.page)
		yield* placeCentral(lobby.page)

		/** Closes `tab`, stays away, and opens the invite link again in the same browser. */
		const leaveAndReturn = (tab, name) =>
			Effect.gen(function* () {
				const before = Option.getOrThrow(Array.last(tab.views))
				const clockBefore = yield* clockText(tab.page)
				const closed = yield* Clock.currentTimeMillis
				yield* p(() => tab.page.close())
				yield* pause(gone)

				const back = yield* openTab(context)
				yield* p(() => back.page.goto(invite))
				yield* shows(back.page, "#status-banner [data-slot=connection]", "^Connected\\.$")
				const clockAfter = yield* clockText(back.page)
				yield* p(() => back.page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true }))
				const opened = yield* Clock.currentTimeMillis
				const after = Option.getOrThrow(Array.head(back.views))
				yield* record(name, {
					awayMillis: opened - closed,
					versions: [before.version, after.version],
					progress: after.stage.view.progress.kind,
					clocks: [before.clocks, after.clocks],
					shown: [clockBefore, clockAfter],
				})
				assert.equal(after.version, before.version, "the room made no move while nobody was there")
				assert.deepEqual(after.stage, before.stage)

				return { before, after, tab: back }
			})

		// Seat B's bot has placed its settlement and pauses before its road.
		yield* logShows(lobby.page, `^${colorOf(lobby.page, "B")} placed a Settlement$`)
		const mid = yield* leaveAndReturn(lobby, "pause-bot-turn")
		assert.equal(mid.after.stage.view.progress.seat, "B")
		assert.equal(mid.after.stage.view.progress.kind, "waiting")
		assert.deepEqual(mid.after.clocks, mid.before.clocks)

		// The bots go on once the player is back, and hand over the player's second placement.
		yield* counts(mid.tab.page, "^Place a settlement$")
		const arrived = yield* Clock.currentTimeMillis
		yield* pause(5000)
		const used = (yield* Clock.currentTimeMillis) - arrived
		const own = yield* leaveAndReturn(mid.tab, "pause-own-turn")
		const full = leftIn(own.before)
		const spent = full - leftIn(own.after)
		assert.equal(own.after.clocks[0].decision, "placement")
		assert.ok(
			Num.between(spent, { minimum: used, maximum: used + 3000 }),
			`the clock spent ${spent} ms: the ${used} ms the tab was open, not the ${gone} ms it was closed`,
		)

		// The seat is still the player's: its own piece is accepted.
		yield* p(() => own.tab.page.locator('[data-slot="board"]').waitFor())
		yield* placeCentral(own.tab.page)
		yield* logShows(own.tab.page, "^You placed a Settlement$")
		process.stdout.write(
			`PASS pause: the only tab closed for ${gone / 1000} s mid bot turn and again on its own turn; the room stayed at versions ${mid.after.version} and ${own.after.version}, and the player's clock spent ${spent} ms\n`,
		)
		yield* p(() => context.close())
	})

/**
 * Two lobbies on a stack started with `SETTLE_CLOCK_SCALE=0.01`, which makes
 * the hour an empty room stays open 36 seconds. One host leaves for good and
 * the room is deleted; the other stays connected past that time, and theirs
 * remains.
 */
const deleteJourney = browser =>
	Effect.gen(function* () {
		const left = yield* hostRoom(browser, "delete-left")
		const kept = yield* hostRoom(browser, "delete-kept")

		/** Asks for a seat with the host's own cookie, which an open room answers with that seat. */
		const ask = ({ context, invite }) =>
			p(() =>
				context.request
					.post(`${origin}/api/rooms/${Str.split("/r/")(invite)[1]}/seats`, {
						headers: { origin },
						data: { probe: false },
					})
					.then(reply => reply.text().then(body => ({ status: reply.status(), body }))),
			)

		yield* p(() => left.page.close())
		const closed = yield* Clock.currentTimeMillis
		yield* pause(25000)
		const open = yield* ask(left)
		assert.equal(open.status, 200, `still open 25 s after its player left: ${open.body}`)
		yield* pause(14000)
		const answer = yield* ask(left)
		const answered = yield* Clock.currentTimeMillis
		yield* record("deleted", { invite: left.invite, millis: answered - closed, ...answer })
		assert.equal(answer.status, 404)
		assert.equal(answer.body, '{"kind":"no-room"}')

		// The host's own browser is told so when it opens the link again.
		const page = yield* p(() => left.context.newPage())
		yield* p(() => page.goto(left.invite))
		yield* p(() => page.locator("#join-room").click())
		yield* shows(page, "#status-banner", "This room does not exist\\. Check the invite link\\.")
		yield* p(() => page.screenshot({ path: `${evidence}/delete-no-room.png`, fullPage: true }))

		const stays = yield* ask(kept)
		assert.equal(stays.status, 200, "a room with its player connected is not deleted")
		yield* shows(kept.page, "#status-banner [data-slot=connection]", "^Connected\\.$")
		yield* p(() => kept.page.locator("#add-bot").click())
		yield* lobbyShows(kept.page, { B: `${colorOf(kept.page, "B")} bot` })
		process.stdout.write(
			`PASS delete: the empty lobby was open after 25 s and answered no-room after ${answered - closed} ms; the one with its host connected remained\n`,
		)
		yield* p(() => left.context.close())
		yield* p(() => kept.context.close())
	})

/** Captures every open tab, as a failed journey left it. */
const captureFailure = p(() =>
	Promise.allSettled(
		Array.map(
			Array.flatMap(players, context => context.pages()),
			(page, index) => page.screenshot({ path: `${evidence}/failed-${index}.png`, timeout: 10000 }),
		),
	),
)

const verify = Effect.acquireUseRelease(
	p(() =>
		browserType.launch({
			headless: true,
			// Playwright would close the browser and leave this script waiting for it.
			handleSIGTERM: false,
			// Headless Firefox and WebKit play the game's sounds on this machine's speakers, so no sound server is in reach.
			env: { ...process.env, PULSE_SERVER: "unix:/dev/null", PIPEWIRE_REMOTE: "none" },
			...(browserName === "chromium" && {
				executablePath: process.env.CHROMIUM_PATH || browserType.executablePath(),
				args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
			}),
		}),
	),
	browser =>
		Effect.gen(function* () {
			yield* journey === "game"
				? gameJourney(browser)
				: journey === "parity"
					? parityJourney(browser)
					: journey === "clocks"
						? clocksJourney(browser)
						: journey === "absent"
							? absentJourney(browser)
							: journey === "solo"
								? soloJourney(browser)
								: journey === "pause"
									? pauseJourney(browser)
									: journey === "delete"
										? deleteJourney(browser)
										: setupJourney(browser)
			assert.deepEqual(errors, [])
		}).pipe(Effect.onError(() => captureFailure)),
	browser => p(() => browser.close()),
)

Effect.runPromise(verify).catch(error => {
	process.stderr.write(`${error.stack ?? error}\n`)
	process.exitCode = 1
})
