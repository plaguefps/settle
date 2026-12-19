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

const require = createRequire(import.meta.url)

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")

const origin = process.env.BOARD_TEST_ORIGIN

// No default: another checkout's stack may hold any port.
assert.ok(origin, "Set BOARD_TEST_ORIGIN to the url that vpr dev printed.")

const evidence = process.env.ROOM_EVIDENCE || "/tmp/settle-room-evidence"

const journey = process.env.ROOM_JOURNEY || "setup"

const ids = ["A", "B", "C", "D"]

const terrains = {
	forest: "lumber",
	pasture: "wool",
	fields: "grain",
	hills: "brick",
	mountains: "ore",
}

const resources = ["lumber", "wool", "grain", "brick", "ore"]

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

const status = page => p(() => page.locator("#setup-status, #turn-status").textContent())

/** The seat a status line opens with, as in `Seat B. Roll the dice.` */
const seatIn = text =>
	Option.map(Str.match(/^Seat ([A-D])/)(text), match => Array.getUnsafe(match, 1))

const ownHand = page =>
	p(() =>
		page.locator("[data-slot=seat-summary] dl").evaluate(dl => {
			const hand = {}

			for (const dt of dl.querySelectorAll("dt"))
				hand[String(dt.textContent)] = Number(dt.nextElementSibling.textContent)

			return hand
		}),
	)

/** Every seat's card total as one tab shows it: its own resources, and counts for the rest. */
const cardCounts = page =>
	p(() =>
		page.locator("[data-slot=seat-summary]").evaluateAll(panels => {
			const counts = {}

			for (const panel of panels) {
				// oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
				const id = String(panel.getAttribute("aria-label")).slice(5, 6)
				let total = 0

				for (const dd of panel.querySelectorAll("dd")) total += Number(dd.textContent)

				for (const count of panel.querySelectorAll("[data-slot=hand-count]"))
					total = Number.parseInt(String(count.textContent), 10)

				counts[id] = total
			}

			return counts
		}),
	)

/** Each tab shows exactly one resource list, its own seat's. */
const assertPrivate = seats =>
	Effect.gen(function* () {
		for (const seat of seats) {
			const own = yield* p(() =>
				seat.page.locator("[data-slot=seat-summary]").evaluateAll(panels => {
					const labels = []

					for (const panel of panels)
						if (panel.querySelectorAll("dl").length > 0)
							labels.push(String(panel.getAttribute("aria-label")))

					return labels
				}),
			)

			assert.equal(own.length, 1, `seat ${seat.id} sees one resource list`)
			assert.ok(
				Array.getUnsafe(own, 0).startsWith(`Seat ${seat.id} `),
				`seat ${seat.id} sees only its own resources`,
			)
		}
	})

/** Everything an accepted or rejected action can change in the acting tab. */
const watched = [
	"#setup-status",
	"#turn-status",
	"[data-slot=seat-summaries]",
	'[aria-label="Game log"]',
	'[aria-label="Development cards"]',
	"[data-slot=trade-controls]",
]

const busy =
	"#roll:disabled, #maritime-pair:disabled, #placement-target:disabled, [id^=victim-]:disabled, input[id^=discard-]:disabled"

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
		const before = yield* signature(page)
		yield* p(input)
		yield* p(() =>
			page.waitForFunction(
				([before, selectors, busy]) => {
					let text = ""

					for (const selector of selectors) {
						for (const node of document.querySelectorAll(selector)) text += String(node.textContent)

						text += "|"
					}

					return (
						text !== before &&
						document.querySelectorAll(busy).length === 0 &&
						// oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
						!String(document.querySelector("#setup-status, #turn-status")?.textContent).startsWith(
							"Sending",
						)
					)
				},
				[before, watched, busy],
			),
		)
	})

const piecesOf = page => p(() => page.locator("[data-slot=owned-pieces]").allTextContents())

/** Waits until every tab shows the pieces the first tab shows. */
const sync = seats =>
	Effect.gen(function* () {
		const pieces = yield* piecesOf(seats[0].page)
		const reference = Array.join(pieces, "|")

		for (const seat of Array.drop(seats, 1))
			yield* p(() =>
				seat.page.waitForFunction(expected => {
					let shown = ""

					for (const piece of document.querySelectorAll("[data-slot=owned-pieces]"))
						shown += `${shown === "" ? "" : "|"}${String(piece.textContent)}`

					return shown === expected
				}, reference),
			)
	})

const openRoom = (browser, count) =>
	Effect.gen(function* () {
		const seats = []

		for (const id of Array.take(ids, count)) {
			const context = yield* p(() =>
				browser.newContext({
					viewport: { width: 1280, height: 900 },
					hasTouch: true,
					recordVideo: { dir: `${evidence}/${journey}-${count}-seat-${id}` },
				}),
			)

			const page = yield* p(() => context.newPage())
			page.setDefaultTimeout(20000)
			page.on("pageerror", error => errors.push(`${id}: ${error.message}`))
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
			assert.equal(you, `You are seat ${seat.id}.`, "the room assigns the lowest free seat")
		}

		yield* p(() =>
			host.getByRole("button", { name: `Start game with ${count} seats`, exact: true }).click(),
		)

		for (const seat of seats) {
			yield* p(() => seat.page.getByRole("heading", { name: "Initial placement" }).waitFor())
			yield* p(() => seat.page.locator("settle-board canvas").waitFor())
		}

		return seats
	})

const closeRoom = seats =>
	Effect.gen(function* () {
		for (const seat of seats) yield* p(() => seat.context.close())
	})

const actorOf = seats =>
	Effect.gen(function* () {
		yield* p(() =>
			seats[0].page.waitForFunction(
				() =>
					// oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
					!String(document.querySelector("#setup-status, #turn-status")?.textContent).startsWith(
						"Sending",
					),
			),
		)
		const text = yield* status(seats[0].page)
		const id = Option.getOrThrowWith(seatIn(text), () => new Error(`No seat acts: ${text}`))

		return Option.getOrThrow(Array.findFirst(seats, seat => seat.id === id))
	})

const canvasPoint = (page, id) =>
	Effect.gen(function* () {
		yield* p(() => page.locator("settle-board").scrollIntoViewIfNeeded())
		const bounds = yield* p(() => page.locator("settle-board canvas").boundingBox())
		const scale = Math.min(bounds.width / 720, bounds.height / 660)

		if (Str.startsWith("h:")(id)) {
			const [q, r] = Array.map(id.slice(2).split(":"), Number)

			return {
				x: bounds.x + bounds.width / 2 + (Math.sqrt(3) / 2) * 58 * (2 * q + r) * scale,
				y: bounds.y + bounds.height / 2 + 29 * 3 * r * scale,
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
				(sum(Array.map(vertices, v => v.y)) / vertices.length) * scale,
		}
	})

const focusedId = page => p(() => page.evaluate(() => document.activeElement?.id ?? ""))

const tabTo = (page, id) =>
	Effect.gen(function* () {
		for (let i = 0; i < 120; i++) {
			const focused = yield* focusedId(page)

			if (focused === id) return
			yield* p(() => page.keyboard.press("Tab"))
		}

		assert.fail(`Could not tab to ${id}`)
	})

const supplies = page => p(() => page.locator("[data-slot=supply]").allTextContents())

const placeEnabled = page =>
	p(() =>
		page.waitForFunction(
			() => document.querySelector("[data-slot=placement-controls] button").disabled === false,
		),
	)

const placeSetup = (seats, count, input) =>
	Effect.gen(function* () {
		const totals = Record.fromEntries(Array.map(Array.take(ids, count), id => [id, empty()]))

		for (let step = 0; step < count * 4; step++) {
			const actor = yield* actorOf(seats)
			const page = actor.page
			yield* p(() => page.locator("#placement-target option").nth(1).waitFor({ state: "attached" }))

			for (const other of Array.filter(seats, seat => seat !== actor)) {
				const options = yield* p(() => other.page.locator("#placement-target option").count())
				assert.equal(options, 1, `only seat ${actor.id}'s tab offers targets at step ${step}`)
			}

			const label = yield* p(() => page.locator("#placement-target option").nth(1).textContent())

			const target = yield* p(() =>
				page.locator("#placement-target option").nth(1).getAttribute("value"),
			)

			assert.match(label, /^[VE]\d+ \([ve]:/)

			if (step >= count * 2 && step % 2 === 0)
				for (const match of label.matchAll(/(forest|pasture|fields|hills|mountains) \d+/g))
					totals[actor.id][terrains[match[1]]]++

			const before = yield* status(seats[0].page)

			if (input === "keyboard") {
				yield* tabTo(page, "placement-target")
				yield* p(() => page.keyboard.press("ArrowDown"))
				yield* placeEnabled(page)
				yield* p(() => page.keyboard.press("Tab"))
				const button = yield* p(() => page.locator(":focus").textContent())
				assert.match(button, /^Place /)
				yield* act(page, () => page.keyboard.press(step % 2 === 0 ? "Enter" : "Space"))
			} else if (step === 1) {
				yield* p(() => page.locator("#placement-target").selectOption(target))
				yield* placeEnabled(page)
				yield* act(page, () =>
					page.locator("[data-slot=placement-controls] button").evaluate(button => {
						button.click()
						button.click()
					}),
				)
			} else {
				const point = yield* canvasPoint(page, target)

				yield* act(page, () =>
					step === 2 ? page.touchscreen.tap(point.x, point.y) : page.mouse.click(point.x, point.y),
				)
			}

			yield* p(() =>
				seats[0].page.waitForFunction(
					before => document.querySelector("#setup-status, #turn-status").textContent !== before,
					before,
				),
			)
			yield* sync(seats)

			const last = step === count * 4 - 1
			const next = last ? actor : yield* actorOf(seats)
			const focus = last ? "roll" : next === actor ? "placement-target" : "setup-status"
			yield* p(() => page.waitForFunction(id => document.activeElement?.id === id, focus))

			const owned = yield* p(() =>
				page
					.locator(
						`[data-slot=seat-summary][aria-label^="Seat ${actor.id} "] [data-slot=owned-pieces]`,
					)
					.textContent(),
			)

			assert.ok(owned.includes(target), `seat ${actor.id} owns ${target}`)

			for (const seat of seats) {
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

			if (input !== "keyboard" && step === 1) {
				const supply = yield* supplies(page)
				assert.equal(
					supply[0],
					"Supply remaining: 4 settlements, 14 roads, 4 cities.",
					"a double click places one road",
				)
			}

			if (input !== "keyboard" && step === count * 2) {
				yield* p(() =>
					page
						.locator("settle-board")
						.evaluate(
							(board, attempt) =>
								board.dispatchEvent(
									new CustomEvent("placement-attempted", { detail: { kind: "setup", attempt } }),
								),
							{
								expected: { generation: 0, step },
								seat: actor.id,
								placement: { kind: "settlement", vertex: target },
							},
						),
				)
				yield* p(() => page.getByText(/The room rejected that placement/).waitFor())
				yield* p(() =>
					page.screenshot({ path: `${evidence}/second-settlement-${count}.png`, fullPage: true }),
				)
			}

			yield* record("placement", { count, input, step, seat: actor.id, target, label })
		}

		yield* assertPrivate(seats)
		const host = seats[0].page
		const final = yield* status(host)
		assert.equal(final, "Seat A. Roll the dice.")

		for (const seat of seats) {
			const targets = yield* p(() => seat.page.locator("#placement-target").count())
			assert.equal(targets, 0)
			const rolls = yield* p(() => seat.page.getByRole("button", { name: "Roll dice" }).count())
			assert.equal(rolls, seat.id === "A" ? 1 : 0, `only seat A may roll, in tab ${seat.id}`)

			for (const supply of yield* supplies(seat.page))
				assert.equal(supply, "Supply remaining: 3 settlements, 13 roads, 4 cities.")
		}

		yield* p(() =>
			host.screenshot({ path: `${evidence}/setup-complete-${count}.png`, fullPage: true }),
		)
		process.stdout.write(`PASS ${count}-seat setup by ${input}, one cookie jar per seat\n`)
	})

/**
 * The seats a seven's status says still owe a discard, in roster order:
 * "Seat B must discard." or "Seats A, B and D must discard."
 */
const owingIn = text =>
	Option.match(Str.match(/Seats? ([A-D](?:, [A-D])*(?: and [A-D])?) must discard/)(text), {
		onNone: () => [],
		onSome: match =>
			Array.map(Array.fromIterable(Str.matchAll(/[A-D]/g)(match[1])), letter => letter[0]),
	})

/**
 * The later roster seat discards first. Every owing tab shows its editor
 * before anyone discards, and keeps it while the others discard.
 */
const nextDiscarder = (seats, owing) =>
	Effect.gen(function* () {
		for (const id of owing) {
			const tab = Option.getOrThrow(Array.findFirst(seats, candidate => candidate.id === id))
			yield* p(() => tab.page.locator("#discard-brick").waitFor())
		}

		const seat = Option.getOrThrow(
			Array.findFirst(seats, candidate => candidate.id === Array.lastNonEmpty(owing)),
		)

		if (owing.length > 1) yield* record("discard-later-first", { seat: seat.id, owing })

		return seat
	})

/** Discards what the seat owes, its largest holdings first. */
const discardFrom = seat =>
	Effect.gen(function* () {
		const fields = yield* p(() =>
			seat.page.locator('input[id^="discard-"]').evaluateAll(inputs => {
				const fields = []

				for (const input of inputs) fields.push({ id: input.id, max: Number(input.max) })

				return fields
			}),
		)

		let remaining = Math.floor(sum(Array.map(fields, field => field.max)) / 2)

		for (const field of Array.sort(fields, (a, b) =>
			a.max === b.max ? 0 : a.max > b.max ? -1 : 1,
		)) {
			const amount = Math.min(field.max, remaining)
			remaining -= amount
			yield* p(() => seat.page.locator(`#${field.id}`).fill(String(amount)))
		}

		yield* act(seat.page, () =>
			seat.page.getByRole("button", { name: "Discard cards", exact: true }).click(),
		)
		yield* record("discard", { seat: seat.id })
	})

const discardAll = seats =>
	Effect.gen(function* () {
		for (;;) {
			const text = yield* status(seats[0].page)
			const owing = owingIn(text)

			if (owing.length === 0) return

			const seat = yield* nextDiscarder(seats, owing)
			yield* discardFrom(seat)
			yield* p(() =>
				seats[0].page.waitForFunction(
					before => document.querySelector("#turn-status").textContent !== before,
					text,
				),
			)
		}
	})

const moveRobber = (page, input) =>
	Effect.gen(function* () {
		const options = yield* p(() => page.locator("#placement-target option").count())
		const index = yield* Random.nextIntBetween(1, options - 1)
		yield* p(() => page.locator("#placement-target").selectOption({ index }))
		const target = yield* p(() => page.locator("#placement-target").inputValue())

		if (input === "canvas") {
			yield* p(() => page.locator("#placement-target").selectOption(""))
			const point = yield* canvasPoint(page, target)
			yield* act(page, () => page.mouse.click(point.x, point.y))
		} else if (input === "keyboard") {
			yield* p(() => page.locator("#placement-target").focus())
			yield* placeEnabled(page)
			yield* p(() => page.keyboard.press("Tab"))
			const button = yield* p(() => page.locator(":focus").textContent())
			assert.equal(button, "Move robber to hex")
			yield* act(page, () => page.keyboard.press("Enter"))
		} else yield* act(page, () => page.getByRole("button", { name: "Move robber to hex" }).click())

		const victims = page.getByRole("button", { name: /^Steal from seat/ })
		const choices = yield* p(() => victims.count())

		if (choices > 0) yield* act(page, () => victims.first().click())

		yield* record("robber", { target })
	})

const findSeven = (seats, count) =>
	Effect.gen(function* () {
		for (let turns = 0; turns < 80; turns++) {
			const actor = yield* actorOf(seats)
			const page = actor.page
			const before = yield* cardCounts(seats[0].page)
			yield* act(page, () => page.getByRole("button", { name: "Roll dice", exact: true }).click())
			const rolled = yield* status(page)
			yield* record("roll", { seat: actor.id, status: rolled })

			if (/rolled seven/.test(rolled)) {
				const after = yield* cardCounts(seats[0].page)
				assert.deepEqual(after, before, "a seven pays no one")
				yield* discardAll(seats)
				yield* p(() =>
					page.locator("#placement-target option").nth(1).waitFor({ state: "attached" }),
				)
				yield* moveRobber(page, count === 3 ? "canvas" : "keyboard")
				yield* p(() => page.getByRole("button", { name: "End turn", exact: true }).waitFor())
				const rerolls = yield* p(() => page.locator("#roll").count())
				assert.equal(rerolls, 0, "a seven resolves without a reroll")
				yield* assertPrivate(seats)
				yield* p(() => page.screenshot({ path: `${evidence}/seven-${count}.png`, fullPage: true }))
				yield* act(page, () => page.getByRole("button", { name: "End turn", exact: true }).click())
				process.stdout.write(
					`PASS ${count}-seat seven: discards in each owing tab, ${count === 3 ? "canvas" : "keyboard"} robber, victim, next roll\n`,
				)

				return
			}

			yield* act(page, () => page.getByRole("button", { name: "End turn", exact: true }).click())
		}

		assert.fail("no seven within 80 real rolls")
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
				yield* p(() => host.getByRole("checkbox", { name: "Show topology" }).click())
				yield* p(() => host.getByText("54 shared vertices · 72 shared edges").waitFor())
				yield* p(() => host.setViewportSize({ width: 360, height: 740 }))
				yield* p(() => host.locator("settle-board").scrollIntoViewIfNeeded())

				const fits = yield* p(() =>
					host.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
				)

				assert.equal(fits, true, "the room fits a 360px viewport")
				yield* p(() => host.screenshot({ path: `${evidence}/mobile.png`, fullPage: true }))
				process.stdout.write("PASS topology toggle and 360px layout\n")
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

const bestOption = page =>
	p(() =>
		page.locator("#placement-target option").evaluateAll(options => {
			const offered = []

			for (const option of options)
				if (option.value !== "")
					offered.push({ value: option.value, label: String(option.textContent) })

			return offered
		}),
	).pipe(
		Effect.map(options =>
			Array.reduce(Array.drop(options, 1), Array.getUnsafe(options, 0), (best, option) =>
				pips(option.label) > pips(best.label) ? option : best,
			),
		),
	)

const targetsFor = (page, kind) =>
	Effect.gen(function* () {
		yield* p(() => page.locator("#build-kind").selectOption(kind))
		yield* p(() =>
			page.waitForFunction(
				kind =>
					document.querySelector('label[for="placement-target"]').textContent === `${kind} target`,
				kind,
			),
		)
		const options = yield* p(() => page.locator("#placement-target option").count())

		return options - 1
	})

const supplyOf = (page, id) =>
	p(() =>
		page
			.locator(`[data-slot=seat-summary][aria-label^="Seat ${id} "] [data-slot=supply]`)
			.textContent(),
	).pipe(
		Effect.map(text => {
			const [settlements, roads, cities] = Array.map(
				Array.fromIterable(text.matchAll(/(\d+) (settlements|roads|cities)/g)),
				match => Number(match[1]),
			)

			return { settlements, roads, cities }
		}),
	)

const won = seats =>
	Effect.gen(function* () {
		for (const seat of seats) {
			const text = yield* status(seat.page)

			if (/ wins with /.test(text)) return true
		}

		return false
	})

const freeRoads = (page, tally) =>
	Effect.gen(function* () {
		for (let i = 0; i < 2; i++) {
			const text = yield* status(page)

			if (!/Place free roads/.test(text)) return
			yield* p(() => page.locator("#placement-target").selectOption({ index: 1 }))
			yield* act(page, () => page.getByRole("button", { name: "Place free road" }).click())
			tally.freeRoads++
		}
	})

/** How many development cards the tab lists as its own, ready or bought this turn. */
const handSize = page =>
	Effect.map(
		p(() => page.locator('[aria-label="Development cards"] li').allTextContents()),
		rows =>
			sum(
				Array.map(rows, row => {
					const [, ready, bought] = Option.getOrThrowWith(
						Option.fromNullishOr(/: (\d+) ready; (\d+) bought this turn$/.exec(row)),
						() => new Error("unreadable development hand row"),
					)

					return Number(ready) + Number(bought)
				}),
			),
	)

const usable = button =>
	Effect.gen(function* () {
		const present = yield* p(() => button.count())
		const enabled = present > 0 ? yield* p(() => button.isEnabled()) : false

		return enabled === true
	})

const playCard = (seat, tally) =>
	Effect.gen(function* () {
		const page = seat.page

		for (const card of ["knight", "road-building", "monopoly", "year-of-plenty"]) {
			const play = page.getByRole("button", { name: `Play ${card}`, exact: true })
			const choose = page.getByRole("button", { name: `Choose ${card}`, exact: true })

			if (yield* usable(play)) {
				yield* act(page, () => play.click())
				yield* record("play", { seat: seat.id, card })
				tally.plays.push(card)

				// A Knight that wins the game (Largest Army) leaves no robber to move.
				if (card === "knight" && !(yield* won([seat]))) yield* moveRobber(page, "selector")

				if (card === "road-building") yield* freeRoads(page, tally)

				return
			}

			if (yield* usable(choose)) {
				yield* p(() => choose.click())
				yield* p(() => page.locator("#development-choice").selectOption({ index: 0 }))
				yield* act(page, () => page.getByRole("button", { name: "Play selected card" }).click())
				yield* record("play", { seat: seat.id, card })
				tally.plays.push(card)

				return
			}
		}
	})

/** What the seat saves for next: a settlement where one fits, else a city on a settlement it owns, else a card. */
const goalFor = (supply, settlementTargets) =>
	supply.settlements > 0 && settlementTargets > 0
		? costs.settlement
		: supply.cities > 0 && supply.settlements < 5
			? costs.city
			: costs.development

const exchange = (page, hand, goal) =>
	Effect.gen(function* () {
		const options = yield* p(() =>
			page.locator("#maritime-pair option").evaluateAll(options => {
				const offered = []

				for (const option of options)
					if (option.value !== "" && option.disabled === false)
						offered.push({
							value: option.value,
							// oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
							rate: Number(String(option.textContent).split(" ")[1]),
						})

				return offered
			}),
		)

		const missing = Array.filter(resources, r => hand[r] < goal[r])

		const choice = Array.findFirst(options, option => {
			const [give, receive] = option.value.split(":")

			return missing.includes(receive) && hand[give] - goal[give] >= option.rate
		})

		if (Option.isNone(choice)) return false
		yield* p(() => page.locator("#maritime-pair").selectOption(choice.value.value))
		yield* act(page, () => page.getByRole("button", { name: "Exchange cards" }).click())
		yield* record("exchange", { pair: choice.value.value, rate: choice.value.rate })

		return true
	})

const build = (page, kind, tally, seat) =>
	Effect.gen(function* () {
		const options = yield* p(() => page.locator("#placement-target option").count())
		const road = yield* Random.nextIntBetween(1, Math.min(2, options - 1))

		const target =
			kind === "road"
				? yield* p(() => page.locator("#placement-target option").nth(road).getAttribute("value"))
				: (yield* bestOption(page)).value

		yield* p(() => page.locator("#placement-target").selectOption(target))
		yield* act(page, () => page.getByRole("button", { name: `Build ${kind}`, exact: true }).click())
		tally.builds[kind]++
		yield* record("build", { seat, kind, target })
	})

const actions = (seat, tally) =>
	Effect.gen(function* () {
		const page = seat.page

		for (let i = 0; i < 16; i++) {
			const text = yield* status(page)

			if (!/Build, trade or end turn/.test(text)) return
			const hand = yield* ownHand(page)
			const supply = yield* supplyOf(page, seat.id)

			if (affords(hand, costs.city) && supply.cities > 0) {
				const cities = yield* targetsFor(page, "city")

				if (cities > 0) {
					yield* build(page, "city", tally, seat.id)
					continue
				}
			}

			const settlementTargets = supply.settlements > 0 ? yield* targetsFor(page, "settlement") : 0

			if (affords(hand, costs.settlement) && settlementTargets > 0) {
				yield* build(page, "settlement", tally, seat.id)
				continue
			}

			if (
				affords(hand, costs.road) &&
				settlementTargets === 0 &&
				supply.settlements > 0 &&
				supply.roads > 0
			) {
				const roads = yield* targetsFor(page, "road")

				if (roads > 0) {
					yield* build(page, "road", tally, seat.id)
					continue
				}
			}

			const buy = page.locator("#buy-development")

			if (affords(hand, costs.development) && !affords(hand, costs.city) && (yield* usable(buy))) {
				yield* act(page, () => buy.click())
				tally.purchases++
				yield* record("purchase", { seat: seat.id })
				continue
			}

			const exchanged = yield* exchange(page, hand, goalFor(supply, settlementTargets))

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
		const ready = yield* status(page)

		if (/Build, trade or end turn/.test(ready)) yield* playCard(actor, tally)

		if (yield* won(seats)) return true
		yield* actions(actor, tally)

		if (yield* won(seats)) return true
		yield* act(page, () => page.getByRole("button", { name: "End turn", exact: true }).click())

		return false
	})

const gameJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3)

		for (let step = 0; step < 12; step++) {
			const actor = yield* actorOf(seats)
			const option = yield* bestOption(actor.page)
			yield* p(() => actor.page.locator("#placement-target").selectOption(option.value))
			yield* act(actor.page, () =>
				actor.page.locator("[data-slot=placement-controls] button").click(),
			)
			yield* record("placement", { seat: actor.id, target: option.value, label: option.label })
			yield* sync(seats)
		}

		yield* p(() => seats[0].page.screenshot({ path: `${evidence}/game-setup.png`, fullPage: true }))

		const tally = newTally()

		for (; tally.turns < 400; tally.turns++) {
			if (yield* won(seats)) break
			const actor = yield* actorOf(seats)
			const page = actor.page
			const rolls = yield* p(() => page.locator("#roll").count())

			if (rolls > 0) {
				yield* act(page, () => page.getByRole("button", { name: "Roll dice", exact: true }).click())
				const rolled = yield* status(page)
				yield* record("roll", { turn: tally.turns, seat: actor.id, status: rolled })

				if (/rolled seven/.test(rolled)) {
					tally.sevens++
					yield* discardAll(seats)
					yield* p(() =>
						page.locator("#placement-target option").nth(1).waitFor({ state: "attached" }),
					)
					yield* moveRobber(page, "selector")
				}
			}

			if (yield* finishTurn(seats, actor, tally)) break

			if (tally.turns % 10 === 0) {
				yield* assertPrivate(seats)
				yield* p(() =>
					seats[0].page.screenshot({
						path: `${evidence}/game-turn-${tally.turns}.png`,
						fullPage: true,
					}),
				)
			}
		}

		const finished = yield* won(seats)
		assert.ok(finished, `a seat reaches ten within 400 turns: ${toJson(tally)}`)
		const announcement = yield* status(seats[0].page)

		const winner = Option.getOrThrow(
			Array.findFirst(seats, seat => announcement.startsWith(`Seat ${seat.id} wins`)),
		)

		yield* p(() => winner.page.waitForFunction(() => document.activeElement?.id === "turn-status"))

		for (const seat of seats) {
			const shown = yield* status(seat.page)
			assert.equal(shown, announcement, `tab ${seat.id} shows the winner`)

			const controls = yield* p(() =>
				seat.page
					.getByRole("button", {
						name: /^(Roll dice|End turn|Build road|Build settlement|Build city|Exchange cards|Buy development card)$/,
					})
					.count(),
			)

			assert.equal(controls, 0, `tab ${seat.id} has no turn controls after the win`)
			const targets = yield* p(() => seat.page.locator("#placement-target").count())
			assert.equal(targets, 0)
			yield* p(() =>
				seat.page.screenshot({ path: `${evidence}/game-won-${seat.id}.png`, fullPage: true }),
			)
		}

		yield* assertPrivate(seats)
		yield* record("won", { announcement, ...tally })
		process.stdout.write(
			`PASS 3-seat game to a win in ${tally.turns + 1} turns: ${announcement} ${toJson(tally)}\n`,
		)
		yield* closeRoom(seats)
	})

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

const waitFocus = (page, id) =>
	p(() => page.waitForFunction(id => document.activeElement?.id === id, id))

/** Presses Tab until the focused element is the button named `name`. */
const tabToButton = (page, name) =>
	Effect.gen(function* () {
		for (let i = 0; i < 120; i++) {
			const focused = yield* p(() =>
				page.evaluate(() =>
					document.activeElement?.tagName === "BUTTON"
						? // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
							String(document.activeElement.textContent).trim()
						: "",
				),
			)

			if (focused === name) return
			yield* p(() => page.keyboard.press("Tab"))
		}

		assert.fail(`Could not tab to the ${name} button`)
	})

/** Presses Tab until the topology checkbox has focus, as a player parks focus away from the turn. */
const tabToCheckbox = page =>
	Effect.gen(function* () {
		for (let i = 0; i < 120; i++) {
			const focused = yield* p(() =>
				page.evaluate(
					() =>
						document.activeElement?.matches('[role="checkbox"], input[type="checkbox"]') ?? false,
				),
			)

			if (focused === true) return
			yield* p(() => page.keyboard.press("Tab"))
		}

		assert.fail("Could not tab to the topology checkbox")
	})

const logOf = page => p(() => page.locator('[aria-label="Game log"] p').allTextContents())

const cardNames = /knight|road-building|year-of-plenty|monopoly|victory/

/**
 * Waits until every tab's log shows a line matching `pattern`, records each
 * tab's whole log, and returns each tab's last matching line.
 */
const logged = (seats, event, pattern) =>
	Effect.gen(function* () {
		const lines = {}

		for (const seat of seats) {
			yield* p(() =>
				seat.page.waitForFunction(source => {
					for (const line of document.querySelectorAll('[aria-label="Game log"] p'))
						if (new RegExp(source).test(String(line.textContent))) return true

					return false
				}, pattern.source),
			)
			const log = yield* logOf(seat.page)
			lines[seat.id] = Option.getOrThrow(Array.findLast(log, line => pattern.test(line)))
			yield* record("log", { event, seat: seat.id, line: lines[seat.id], log })
		}

		return lines
	})

/** Sends an offer of one card for one, or for `asks`, from `from`'s tab to seat `to`. */
const sendOffer = (from, to, give, receive, asks = 1) =>
	Effect.gen(function* () {
		const page = from.page
		yield* p(() =>
			page.getByRole("button", { name: `Propose as seat ${from.id} to seat ${to}` }).click(),
		)
		yield* p(() => page.locator(`#trade-give-${give}`).fill("1"))
		yield* p(() => page.locator(`#trade-receive-${receive}`).fill(String(asks)))
		yield* act(page, () => page.getByRole("button", { name: "Send offer" }).click())
	})

const proposeTrade = (from, to, give, receive) =>
	Effect.gen(function* () {
		yield* sendOffer(from, to.id, give, receive)
		yield* p(() => to.page.getByRole("button", { name: `Decline as seat ${to.id}` }).waitFor())
	})

const most = hand =>
	Array.reduce(resources, "lumber", (best, resource) =>
		hand[resource] > hand[best] ? resource : best,
	)

/** Proposes from the actor to the next seat three times: declined, cancelled, accepted. */
const offerLogs = (seats, actor) =>
	Effect.gen(function* () {
		const to = Option.getOrThrow(
			Array.findFirst(seats, seat => seat.id === ids[(ids.indexOf(actor.id) + 1) % seats.length]),
		)

		const mine = yield* ownHand(actor.page)
		const give = most(mine)
		const theirs = yield* ownHand(to.page)
		const receive = most({ ...theirs, [give]: -1 })
		const terms = `give 1 ${give}; request 1 ${receive}`
		const outcomes = {}

		const bystander = Option.getOrThrow(
			Array.findFirst(seats, seat => seat !== actor && seat !== to),
		)

		yield* tabToCheckbox(bystander.page)
		const parked = yield* focusOf(bystander.page)
		const before = yield* recordFocus(seats, "before the offers")
		outcomes.focus = [before]

		yield* proposeTrade(actor, to, give, receive)
		yield* act(to.page, () =>
			to.page.getByRole("button", { name: `Decline as seat ${to.id}` }).click(),
		)
		outcomes.declined = yield* logged(
			seats,
			"declined",
			new RegExp(
				`^Seat ${to.id} closed seat ${actor.id} to seat ${to.id}: ${terms}\\. No cards moved\\.$`,
			),
		)

		yield* proposeTrade(actor, to, give, receive)
		yield* act(actor.page, () =>
			actor.page.getByRole("button", { name: `Cancel as seat ${actor.id}` }).click(),
		)
		outcomes.cancelled = yield* logged(
			seats,
			"cancelled",
			new RegExp(
				`^Seat ${actor.id} closed seat ${actor.id} to seat ${to.id}: ${terms}\\. No cards moved\\.$`,
			),
		)

		yield* proposeTrade(actor, to, give, receive)
		yield* waitFocus(to.page, "trade-close-recipient")
		const reached = yield* recordFocus(seats, "offer reached its recipient")
		outcomes.focus.push(reached)
		yield* act(to.page, () =>
			to.page.getByRole("button", { name: `Accept as seat ${to.id}` }).click(),
		)
		outcomes.accepted = yield* logged(
			seats,
			"accepted",
			new RegExp(
				`^Seat ${to.id} accepted seat ${actor.id} to seat ${to.id}: ${terms}\\. Both payments transferred\\. Bank unchanged\\.$`,
			),
		)
		const after = yield* recordFocus(seats, "after the offers")
		outcomes.focus.push(after)
		assert.equal(after[bystander.id], parked, `seat ${bystander.id} keeps its focus`)

		return outcomes
	})

/** Rolls by keyboard; on a seven owing discards, discards and moves the robber by keyboard, recording focus at each step. */
const keyboardSeven = (seats, actor) =>
	Effect.gen(function* () {
		const page = actor.page
		const counts = yield* cardCounts(seats[0].page)
		const owing = Array.filter(seats, seat => counts[seat.id] > 7)
		const bystanders = Array.filter(seats, seat => seat !== actor && counts[seat.id] <= 7)

		const parked = {}

		for (const seat of bystanders) {
			yield* tabToCheckbox(seat.page)
			parked[seat.id] = yield* focusOf(seat.page)
		}

		yield* tabTo(page, "roll")
		yield* recordFocus(seats, "before roll")
		yield* act(page, () => page.keyboard.press("Enter"))
		const rolled = yield* status(page)
		yield* record("roll", { seat: actor.id, status: rolled })

		if (!/rolled seven/.test(rolled) || owing.length === 0) return { rolled, proven: false }
		const sevenFocus = yield* recordFocus(seats, "after the seven")
		const steps = [sevenFocus]

		for (;;) {
			const text = yield* status(seats[0].page)
			const owing = owingIn(text)

			if (owing.length === 0) break

			const seat = yield* nextDiscarder(seats, owing)
			yield* waitFocus(seat.page, "discard-brick")
			const owes = yield* recordFocus(seats, `seat ${seat.id} owes a discard`)
			steps.push(owes)

			const fields = yield* p(() =>
				seat.page.locator('input[id^="discard-"]').evaluateAll(inputs => {
					const fields = []

					for (const input of inputs) fields.push({ id: input.id, max: Number(input.max) })

					return fields
				}),
			)

			let remaining = Math.floor(sum(Array.map(fields, field => field.max)) / 2)

			for (const field of fields) {
				const amount = Math.min(field.max, remaining)
				remaining -= amount
				yield* tabTo(seat.page, field.id)
				yield* p(() => seat.page.keyboard.press("Control+A"))
				yield* p(() => seat.page.keyboard.type(String(amount)))
			}

			yield* tabToButton(seat.page, "Discard cards")
			yield* act(seat.page, () => seat.page.keyboard.press("Enter"))
			yield* p(() =>
				seats[0].page.waitForFunction(
					before => document.querySelector("#turn-status").textContent !== before,
					text,
				),
			)

			for (const other of seats) yield* sync([seats[0], other])
			const discarded = yield* recordFocus(seats, `seat ${seat.id} discarded`)
			steps.push(discarded)
		}

		yield* waitFocus(page, "placement-target")
		const reached = yield* recordFocus(seats, "robber decision reached the roller")
		steps.push(reached)

		for (const seat of bystanders)
			assert.equal(reached[seat.id], parked[seat.id], `seat ${seat.id} keeps its focus`)

		yield* p(() => page.keyboard.press("ArrowDown"))
		const hex = yield* p(() => page.locator("#placement-target").inputValue())
		assert.notEqual(hex, "", "the arrow key chose a robber hex")
		yield* placeEnabled(page)
		yield* tabToButton(page, "Move robber to hex")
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

/** Plays a ready Year of Plenty by keyboard: choose, cancel, choose again, play. */
const keyboardPlenty = (seats, actor) =>
	Effect.gen(function* () {
		const page = actor.page

		yield* tabTo(page, "development-open-play-year-of-plenty")
		yield* act(page, () => page.keyboard.press("Enter"))
		yield* waitFocus(page, "development-choice")
		const chose = yield* recordFocus(seats, "chose year-of-plenty")
		yield* tabToButton(page, "Cancel card choice")
		yield* p(() => page.keyboard.press("Enter"))
		yield* waitFocus(page, "development-open-play-year-of-plenty")
		const cancelled = yield* recordFocus(seats, "cancelled the choice")
		yield* p(() => page.keyboard.press("Enter"))
		yield* waitFocus(page, "development-choice")
		const again = yield* recordFocus(seats, "chose again")
		yield* tabToButton(page, "Play selected card")
		yield* act(page, () => page.keyboard.press("Enter"))
		const played = yield* recordFocus(seats, "played")
		yield* p(() => page.screenshot({ path: `${evidence}/parity-plenty.png`, fullPage: true }))

		return { chose, cancelled, again, played }
	})

const parityJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3)

		for (let step = 0; step < 12; step++) {
			const actor = yield* actorOf(seats)
			const option = yield* bestOption(actor.page)
			yield* p(() => actor.page.locator("#placement-target").selectOption(option.value))
			yield* act(actor.page, () =>
				actor.page.locator("[data-slot=placement-controls] button").click(),
			)
			yield* sync(seats)
		}

		const proof = {
			seven: Option.none(),
			offers: Option.none(),
			plenty: Option.none(),
			exchange: Option.none(),
			purchase: Option.none(),
		}

		for (let turn = 0; turn < 400; turn++) {
			if (
				Option.isSome(proof.seven) &&
				Option.isSome(proof.offers) &&
				Option.isSome(proof.plenty) &&
				Option.isSome(proof.exchange) &&
				Option.isSome(proof.purchase)
			)
				break

			if (yield* won(seats)) break
			const actor = yield* actorOf(seats)
			const page = actor.page
			const rolls = yield* p(() => page.locator("#roll").count())

			if (rolls > 0) {
				const seven = Option.isNone(proof.seven)
					? yield* keyboardSeven(seats, actor)
					: { rolled: "", proven: false, steps: [] }

				if (seven.proven) proof.seven = Option.some(seven.steps)
				else {
					if (Option.isSome(proof.seven))
						yield* act(page, () =>
							page.getByRole("button", { name: "Roll dice", exact: true }).click(),
						)
					const rolled = yield* status(page)

					if (/rolled seven/.test(rolled)) {
						yield* discardAll(seats)
						yield* p(() =>
							page.locator("#placement-target option").nth(1).waitFor({ state: "attached" }),
						)
						yield* moveRobber(page, "selector")
					}
				}
			}

			// Hands stay large until the seven with discards has been proven.
			if (Option.isNone(proof.seven)) {
				yield* act(page, () => page.getByRole("button", { name: "End turn", exact: true }).click())
				continue
			}

			if (Option.isNone(proof.offers)) {
				const next = Option.getOrThrow(
					Array.findFirst(
						seats,
						seat => seat.id === ids[(ids.indexOf(actor.id) + 1) % seats.length],
					),
				)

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

			if (
				Option.isNone(proof.plenty) &&
				(yield* usable(page.locator("#development-open-play-year-of-plenty")))
			) {
				const plenty = yield* keyboardPlenty(seats, actor)
				proof.plenty = Option.some(plenty)
				yield* logged(seats, "played", new RegExp(`^Seat ${actor.id} played year-of-plenty\\.$`))
			}

			for (let i = 0; i < 8; i++) {
				const hand = yield* ownHand(page)
				const buy = page.locator("#buy-development")

				if (affords(hand, costs.development) && (yield* usable(buy))) {
					const held = yield* Effect.forEach(seats, seat => handSize(seat.page), { concurrency: 1 })
					yield* act(page, () => buy.click())

					const bought = yield* logged(
						seats,
						"purchase",
						new RegExp(`^Seat ${actor.id} bought a development card\\.`),
					)

					proof.purchase = Option.some(bought)

					for (const [index, seat] of seats.entries()) {
						assert.equal(bought[seat.id], `Seat ${actor.id} bought a development card.`)
						const size = yield* handSize(seat.page)
						assert.equal(
							size,
							Array.getUnsafe(held, index) + (seat === actor ? 1 : 0),
							`seat ${seat.id} lists the purchase only in the buyer's own hand`,
						)

						const log = yield* logOf(seat.page)

						assert.doesNotMatch(
							Array.join(
								Array.filter(log, line => !/ played /.test(line)),
								"\n",
							),
							cardNames,
						)
					}

					continue
				}

				const before = yield* logOf(seats[0].page)

				if (!(yield* exchange(page, hand, costs.development))) break

				const traded = yield* logged(
					seats,
					"exchange",
					new RegExp(`^Seat ${actor.id} traded \\d \\w+ for 1 \\w+\\.$`),
				)

				if (!Array.contains(before, traded[seats[0].id])) proof.exchange = Option.some(traded)
			}

			const status_ = yield* status(page)

			if (/Build, trade or end turn/.test(status_)) {
				const kept = yield* handSize(page)
				yield* act(page, () => page.getByRole("button", { name: "End turn", exact: true }).click())
				const after = yield* handSize(page)
				assert.equal(after, kept, `seat ${actor.id} lists its hand after its turn`)
			}
		}

		yield* assertPrivate(seats)
		assert.ok(Option.isSome(proof.seven), "a seven with discards was resolved by keyboard")
		assert.ok(Option.isSome(proof.offers), "declined, cancelled and accepted offers were logged")
		assert.ok(Option.isSome(proof.plenty), "a Year of Plenty was played by keyboard")
		assert.ok(Option.isSome(proof.exchange), "an exchange was logged")
		assert.ok(Option.isSome(proof.purchase), "a purchase was logged")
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
				const log = yield* p(() => page.locator('[aria-label="Game log"] p').allTextContents())

				return yield* Effect.die(
					new Error(
						`${selector} never matched /${source}/; it reads: ${text}; log: ${log.join(" | ")}`,
						{ cause: error },
					),
				)
			}),
		),
	)

/** Waits until a line of `page`'s game log matches `source`, and returns that line. */
/**
 * Waits for a log line matching `source` that is not in `before`, a log read
 * earlier. The log keeps its last ten lines, so the lines `before` still holds
 * are the longest run that ends it and starts the current log.
 */
const logShows = (page, source, timeout = 60000, before = []) =>
	Effect.gen(function* () {
		yield* p(() =>
			page.waitForFunction(
				({ source, before }) => {
					const log = []

					for (const line of document.querySelectorAll('[aria-label="Game log"] p'))
						log.push(String(line.textContent))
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
	Option.match(Str.match(/(\d+) s left/)(text), {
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
		yield* p(() => page.locator("#placement-target option").nth(1).waitFor({ state: "attached" }))

		const target = yield* p(() =>
			page.locator("#placement-target option[value*='v:']").evaluateAll(options => {
				let best = ""
				let nearest = Infinity

				for (const { value } of options) {
					let distance = 0

					// A lattice step across is the square root of three times a step down.
					for (const [, x, y] of value.matchAll(/v:(-?\d+):(-?\d+)/g))
						distance += 3 * Number(x) ** 2 + Number(y) ** 2

					if (distance < nearest) {
						best = value
						nearest = distance
					}
				}

				return best
			}),
		)

		yield* p(() => page.locator("#placement-target").selectOption(target))
		yield* placeEnabled(page)
		yield* act(page, () => page.locator("[data-slot=placement-controls] button").click())
	})

/**
 * Seat B joins and never acts again: the room's clocks play for it. Seats A
 * and C play quickly but never discard, move the robber, or steal, so those
 * clocks run out too. Needs the stack started with a short clock scale, such
 * as `SETTLE_CLOCK_SCALE=0.2`.
 */
const clocksJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3)
		const [a, b, c] = seats
		const proof = {}

		// The countdown counts down in the idle tab too.
		yield* shows(b.page, "#clock-status", "^Seat A to place a settlement and road: \\d+ s left\\.$")
		const first = yield* clockText(b.page)
		yield* pause(2200)
		const later = yield* clockText(b.page)
		assert.ok(secondsIn(later) < secondsIn(first), `the countdown runs: ${first} then ${later}`)
		proof.countdown = { first, later }
		yield* record("clock", { seat: "B", first, later })
		yield* p(() => b.page.screenshot({ path: `${evidence}/clocks-countdown.png`, fullPage: true }))

		// Placement: seat B's two placement turns run out and the room places both pieces.
		for (;;) {
			const text = yield* status(a.page)

			if (/Roll the dice/.test(text)) break
			const actor = yield* actorOf(seats)

			if (actor === b) {
				const clock = yield* clockText(a.page)
				yield* record("waiting", { seat: "B", status: text, clock })
				yield* p(() =>
					a.page.waitForFunction(
						before => document.querySelector("#setup-status, #turn-status")?.textContent !== before,
						text,
						{ timeout: 120000 },
					),
				)
			} else yield* placeCentral(actor.page)
		}

		const bPieces = yield* p(() =>
			a.page
				.locator('[data-slot=seat-summary][aria-label^="Seat B "] [data-slot=owned-pieces]')
				.textContent(),
		)

		assert.match(bPieces, /v:/, "the room placed seat B's pieces")
		proof.placement = bPieces
		yield* record("placed-for-idle-seat", { pieces: bPieces })

		// Seat B's placement clock running out marked it absent: its tab was disconnected for
		// inactivity and the bot placed its second turn. It joins again for the clocks below.
		proof.placementAway = yield* clockText(a.page)
		assert.match(proof.placementAway, /Seat B is away/)
		yield* shows(
			b.page,
			"#status-banner [data-slot=connection]",
			"^Disconnected for inactivity\\.$",
		)
		yield* p(() => b.page.locator("#rejoin-room").click())
		yield* shows(b.page, "#status-banner [data-slot=connection]", "^Connected\\.$", 30000)
		proof.placementBack = yield* logShows(a.page, "^Seat B joined again\\.$")
		yield* record("placement-absent", { away: proof.placementAway, back: proof.placementBack })

		// Seat A rolls, offers idle seat B a trade, and the offer's clock cancels it.
		yield* act(a.page, () => a.page.getByRole("button", { name: "Roll dice", exact: true }).click())
		yield* p(() =>
			a.page
				.getByRole("button", { name: "Propose as seat A to seat B" })
				.waitFor({ timeout: 30000 }),
		)
		const hand = yield* ownHand(a.page)
		const give = most(hand)
		const receive = give === "ore" ? "grain" : "ore"
		yield* p(() => a.page.getByRole("button", { name: "Propose as seat A to seat B" }).click())
		yield* p(() => a.page.locator(`#trade-give-${give}`).fill("1"))
		yield* p(() => a.page.locator(`#trade-receive-${receive}`).fill("1"))
		yield* act(a.page, () => a.page.getByRole("button", { name: "Send offer" }).click())
		yield* shows(b.page, "#clock-status", "^Seat B to answer the trade offer: \\d+ s left\\.")
		proof.trade = yield* logShows(a.page, "^The offer from seat A to seat B expired: ")
		yield* logShows(b.page, "^The offer from seat A to seat B expired: ")
		yield* record("trade-expired", { line: proof.trade })
		yield* p(() => a.page.screenshot({ path: `${evidence}/clocks-trade.png`, fullPage: true }))

		const endTurn = a.page.getByRole("button", { name: "End turn", exact: true })

		if (yield* usable(endTurn)) yield* act(a.page, () => endTurn.click())

		// Seat B's turn: the room rolls for it, then the bot plays out the rest of the turn.
		proof.roll = yield* logShows(a.page, "^Seat B's clock ran out; the room played roll for it\\.$")
		yield* shows(a.page, "#clock-status", "^Seat B to finish the turn: \\d+ s left\\.")
		proof.turnClock = yield* clockText(a.page)
		// The turn clock running out marks seat B absent: the bot ends its turn, and the room
		// disconnects its tab for inactivity.
		proof.playout = yield* logShows(
			a.page,
			"^The bot played end-turn for absent seat B\\.$",
			120000,
		)
		// Seat C's roll clock is short at this scale; its turn may already have begun.
		yield* shows(a.page, "#clock-status", "^Seat C to (roll|finish the turn): \\d+ s left\\.")
		yield* shows(
			b.page,
			"#status-banner [data-slot=connection]",
			"^Disconnected for inactivity\\.$",
		)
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
			// Absent seat B discards at once; seats A and C never discard, so theirs ran out.
			const line = Array.findLast(log, line => /^Seat [AC] discarded \d+ cards\.$/.test(line))

			if (Option.isSome(line)) {
				discard = line
				break
			}

			const clock = yield* clockText(a.page)

			if (/ to discard: \d+ s left\./.test(clock)) windowClock = clock
			const text = yield* status(a.page)
			// The bot plays absent seat B well enough to win first, and then no seven can come.
			assert.doesNotMatch(text, /Game over\./, "the game ended before a discard expired; run again")
			const actor = Array.findFirst([a, c], seat => Option.contains(seatIn(text), seat.id))

			if (Option.isSome(actor)) {
				const page = actor.value.page
				const roll = page.getByRole("button", { name: "Roll dice", exact: true })
				const end = page.getByRole("button", { name: "End turn", exact: true })

				if (yield* usable(roll)) {
					yield* act(page, () => roll.click()).pipe(Effect.timeout("5 seconds"), Effect.ignore)
					continue
				}

				const current = yield* status(page)

				if (/Build, trade or end turn/.test(current) && (yield* usable(end))) {
					yield* act(page, () => end.click()).pipe(Effect.timeout("5 seconds"), Effect.ignore)
					continue
				}
			}

			yield* pause(100)
		}

		proof.discard = Option.getOrThrow(discard)
		assert.match(windowClock, / to discard: \d+ s left\./, "the discard window showed its clock")
		proof.windowClock = windowClock
		yield* record("discard-expired", { line: proof.discard, clock: windowClock })
		yield* p(() => a.page.screenshot({ path: `${evidence}/clocks-discard.png`, fullPage: true }))

		yield* assertPrivate(seats)

		for (const seat of seats)
			yield* record("final-log", { seat: seat.id, log: yield* logOf(seat.page) })

		process.stdout.write(
			`PASS clocks: idle seat B placed, rolled and played by the room, then disconnected as absent; offer expired; discard expired (${proof.discard})\n`,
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
		const roll = page.getByRole("button", { name: "Roll dice", exact: true })
		const end = page.getByRole("button", { name: "End turn", exact: true })
		yield* p(() => roll.or(end).first().waitFor({ timeout: 60000 }))

		if (yield* usable(roll)) yield* act(page, () => roll.click())
		yield* endTurnOf(seat)
	})

const endTurnOf = seat =>
	Effect.gen(function* () {
		const page = seat.page
		yield* shows(page, "#turn-status", "Build, trade or end turn", 30000)
		yield* act(page, () => page.getByRole("button", { name: "End turn", exact: true }).click())
	})

/**
 * Seat B lets its turn clock run out: the room disconnects its tab for
 * inactivity, the tab does not reconnect on its own, and the bot plays seat
 * B's later decisions as soon as they arrive, including a reply to an offer.
 * Seat B then joins again and plays its next turn itself on normal clocks.
 * Needs the stack started with a short clock scale, such as
 * `SETTLE_CLOCK_SCALE=0.2` (2 s roll and offer clocks, 0.1 s bot pace).
 */
const absentJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3)
		const [a, b, c] = seats
		const proof = {}
		let sockets = 0
		b.page.on("websocket", () => sockets++)

		// Every seat places at once.
		for (;;) {
			const text = yield* status(a.page)

			if (/Roll the dice/.test(text)) break
			const actor = yield* actorOf(seats)
			yield* placeCentral(actor.page)
		}

		// Seat A plays its turn; seat B then idles through its roll and its turn.
		yield* quickTurn(a)
		yield* shows(a.page, "#clock-status", "^Seat B to roll: \\d+ s left\\.")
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

		proof.away = yield* logShows(a.page, "^Seat B ran out of time and is away\\.")
		yield* shows(a.page, "#clock-status", "Seat B is away: its turn ran out of time\\.")
		yield* shows(c.page, "#clock-status", "Seat B is away: its turn ran out of time\\.")
		yield* record("absent", { notice: proof.notice, away: proof.away })

		// The bot finishes seat B's turn; seat C plays its own.
		yield* shows(a.page, "#turn-status", "^Seat C", 30000)
		yield* quickTurn(c)

		// Seat A offers absent seat B a trade on each turn it can, and the bot declines it at once.
		const tradeClock = 2000
		const rollClock = 2000

		let offered = false

		for (let round = 0; round < 4 && !offered; round++) {
			const roll = a.page.getByRole("button", { name: "Roll dice", exact: true })
			yield* p(() => roll.waitFor({ timeout: 60000 }))
			yield* act(a.page, () => roll.click())
			yield* shows(a.page, "#turn-status", "Build, trade or end turn", 30000)
			const hand = yield* ownHand(a.page)

			if (sum(Record.values(hand)) > 0) {
				const give = most(hand)
				const receive = give === "ore" ? "grain" : "ore"
				yield* p(() => a.page.getByRole("button", { name: "Propose as seat A to seat B" }).click())
				yield* p(() => a.page.locator(`#trade-give-${give}`).fill("1"))
				yield* p(() => a.page.locator(`#trade-receive-${receive}`).fill("1"))
				const sent = yield* Clock.currentTimeMillis
				yield* p(() => a.page.getByRole("button", { name: "Send offer" }).click())
				offered = true
				proof.declined = yield* logShows(
					a.page,
					"^The bot declined for absent seat B the offer from seat A: ",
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

			// Seat A ends its turn; the bot rolls for absent seat B at once, not after B's roll clock.
			// Lines from an earlier round do not count.
			const earlier = yield* logOf(a.page)
			const ended = yield* Clock.currentTimeMillis
			yield* endTurnOf(a)

			const rolled = yield* logShows(
				a.page,
				"^The bot played roll for absent seat B\\.$",
				30000,
				earlier,
			)

			const playedAt = yield* Clock.currentTimeMillis
			proof.rollMillis = playedAt - ended
			assert.ok(
				proof.rollMillis < rollClock,
				`absent seat B rolled ${proof.rollMillis} ms after its turn arrived, before its ${rollClock} ms clock (${rolled})`,
			)
			yield* logShows(a.page, "^The bot played end-turn for absent seat B\\.$", 30000, earlier)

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
		proof.joined = yield* logShows(a.page, "^Seat B joined again\\.$")
		yield* p(() =>
			a.page.waitForFunction(
				() => !/is away/.test(String(document.querySelector("#clock-status")?.textContent)),
			),
		)
		assert.equal(sockets, 1, "Join again opened exactly one socket")

		// Seats C and A play their turns; seat B's roll then runs B's own clock, and B plays it itself.
		yield* quickTurn(c)
		yield* quickTurn(a)
		yield* shows(a.page, "#clock-status", "^Seat B to roll: \\d+ s left\\.")
		proof.clock = yield* clockText(a.page)
		yield* quickTurn(b)
		proof.ownTurn = yield* logShows(a.page, "^Seat B ended turn\\. Seat C to roll\\.$")

		// The log keeps ten lines; check those after the rejoin, if it is still among them.
		const log = yield* logOf(a.page)
		const joinedAt = Array.findLastIndex(log, line => line === "Seat B joined again.")

		const after = Option.match(joinedAt, {
			onNone: () => log,
			onSome: index => log.slice(index + 1),
		})

		yield* record("after-rejoin", { log })
		assert.ok(
			!Array.some(after, line => line.endsWith(" for absent seat B.")),
			"no bot move for seat B after it joined again",
		)
		assert.ok(
			Array.some(after, line => line.startsWith("Seat B rolled ")),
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

/** The seats of the lobby as the tab lists them, without the host and you marks. */
const rowsOf = page =>
	Effect.map(
		p(() => page.locator('[aria-label="Seats"] li > span').allTextContents()),
		Array.map(row => Option.getOrThrow(Str.match(/^Seat [A-D]: \w+/)(row))[0]),
	)

/** Waits until the lobby lists seats B and C as `b` and `c`. */
const lobbyShows = (page, b, c) =>
	shows(page, '[aria-label="Seats"]', `Seat B: ${b}.*Seat C: ${c}.*Seat D: open`)

/** What the player must do next, once the bots have moved: place, discard, answer an offer, roll, or nothing after a win. */
const nextDecision = page =>
	p(() =>
		page
			.waitForFunction(
				turnLine => {
					const text = String(document.querySelector(turnLine)?.textContent ?? "")

					if (/ wins with /.test(text)) return "won"

					if (document.querySelectorAll("#roll:enabled").length > 0) return "roll"

					if (document.querySelectorAll("#discard-brick:enabled").length > 0) return "discard"

					if (document.querySelectorAll("#trade-close-recipient:enabled").length > 0) return "offer"

					return document.querySelectorAll("#placement-target:enabled option:not([value=''])")
						.length > 0
						? "place"
						: false
				},
				"#setup-status, #turn-status",
				{ timeout: 120000 },
			)
			.then(handle => handle.jsonValue()),
	)

/** The last offer the log names that was made to seat A: who made it, and its terms. */
const offerIn = page =>
	Effect.map(logOf(page), log => {
		const [, from, terms] = Option.getOrThrowWith(
			Array.findLast(
				Array.map(log, Str.match(/^Seat ([A-D]) offered seat A (.+)\.$/)),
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
			accept
				? `^Seat A accepted seat ${from} to seat A: ${terms}\\. Both payments transferred\\. Bank unchanged\\.$`
				: `^Seat A closed seat ${from} to seat A: ${terms}\\. No cards moved\\.$`,
			20000,
			before,
		)

		// The first answers prove a decline only when the player could have accepted.
		if (accept) trades.accepted++
		else if (affordable) trades.declined++
		yield* record("bot offer", { from, terms, affordable, accept, line })
	})

/**
 * Seat A's offers on its own turn: first one no bot takes, asking three cards for one, then one for
 * one to each bot, a turn at a time, until a bot has accepted.
 */
const offerToBots = (player, turn, trades) =>
	Effect.gen(function* () {
		const { page } = player

		for (const to of ["B", "C"]) {
			const hand = yield* ownHand(page)
			const give = most(hand)

			if (hand[give] === 0 || (trades.refused > 0 && trades.taken > 0)) return
			const asks = trades.refused === 0 ? 3 : 1
			const wanted = Array.filter(resources, resource => resource !== give)
			const receive = wanted[(turn + ids.indexOf(to)) % wanted.length]
			const terms = `give 1 ${give}; request ${asks} ${receive}`
			const before = yield* logOf(page)
			yield* sendOffer(player, to, give, receive, asks)

			const line = yield* logShows(
				page,
				`^(The bot in seat ${to} declined the offer from seat A: ${terms}\\. No cards moved|Seat ${to} accepted seat A to seat ${to}: ${terms}\\. Both payments transferred\\. Bank unchanged)\\.$`,
				20000,
				before,
			)

			const taken = / accepted /.test(line)
			assert.ok(asks === 1 || !taken, "no bot gives three cards for one")
			trades[taken ? "taken" : "refused"]++
			yield* record("player offer", { to, terms, line })

			if (taken) yield* p(() => page.screenshot({ path: `${evidence}/solo-offer-accepted.png` }))
		}
	})

/**
 * One player, one tab, against two bots, from an empty page to a winner. The
 * tab's clocks run, so the stack's scale must leave this runner time to act:
 * 0.5 does, and halves the bots' pace.
 */
const soloJourney = browser =>
	Effect.gen(function* () {
		const context = yield* p(() =>
			browser.newContext({
				viewport: { width: 1280, height: 900 },
				recordVideo: { dir: `${evidence}/solo` },
			}),
		)

		const tabs = []
		const sockets = []
		const frames = []
		context.on("page", page => tabs.push(page))
		const page = yield* p(() => context.newPage())
		page.setDefaultTimeout(20000)
		page.on("pageerror", error => errors.push(`A: ${error.message}`))
		page.on("websocket", socket => {
			if (!Str.includes("/api/rooms/")(socket.url())) return
			sockets.push(socket)
			socket.on("framereceived", ({ payload }) => frames.push(String(payload)))
		})
		const player = { id: "A", page }
		const seats = [player]

		yield* p(() => page.goto(`${origin}/`))
		yield* p(() => page.locator("#create-room").click())
		yield* p(() => page.waitForURL(/\/r\/[a-z0-9]+$/))
		yield* record("room", { invite: page.url(), seats: 1, bots: 2 })
		yield* lobbyShows(page, "open", "open")
		const addBot = page.locator("#add-bot")
		yield* p(() => addBot.click())
		yield* lobbyShows(page, "bot", "open")
		yield* p(() => addBot.click())
		yield* lobbyShows(page, "bot", "bot")
		yield* p(() => page.screenshot({ path: `${evidence}/solo-lobby.png`, fullPage: true }))

		// The host takes a bot out, then puts one back in the gap it left.
		yield* p(() => page.getByRole("button", { name: "Remove seat B", exact: true }).click())
		yield* lobbyShows(page, "open", "bot")
		yield* p(() => addBot.click())
		yield* lobbyShows(page, "bot", "bot")
		const rows = yield* rowsOf(page)
		assert.deepEqual(rows, ["Seat A: taken", "Seat B: bot", "Seat C: bot", "Seat D: open"])
		yield* p(() =>
			page.getByRole("button", { name: "Start game with 3 seats", exact: true }).click(),
		)
		yield* p(() => page.locator("settle-board canvas").waitFor())

		for (let placed = 0; placed < 4; placed++) {
			const decision = yield* nextDecision(page)
			assert.equal(decision, "place", "the player places its own four pieces")
			const option = yield* bestOption(page)
			const point = yield* canvasPoint(page, option.value)
			yield* act(page, () => page.mouse.click(point.x, point.y))
			yield* record("placement", { seat: "A", target: option.value, label: option.label })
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
			yield* act(page, () => page.getByRole("button", { name: "Roll dice", exact: true }).click())
			const rolled = yield* status(page)
			yield* record("roll", { turn: tally.turns, seat: "A", status: rolled })

			if (/rolled seven/.test(rolled)) {
				tally.sevens++

				if (Array.contains(owingIn(rolled), "A")) yield* discardFrom(player)
				yield* p(() =>
					page.locator("#placement-target option").nth(1).waitFor({ state: "attached" }),
				)
				yield* moveRobber(page, "canvas")
			}

			yield* offerToBots(player, tally.turns, trades)

			if (tally.turns === 10)
				yield* p(() => page.screenshot({ path: `${evidence}/solo-mid-game.png`, fullPage: true }))

			if (yield* finishTurn(seats, player, tally)) break
		}

		const announcement = yield* status(page)
		yield* p(() => page.screenshot({ path: `${evidence}/solo-won.png`, fullPage: true }))
		assert.match(announcement, /^Seat [ABC] wins with /, `no winner: ${toJson(tally)}`)
		assert.ok(tally.turns > 10, "the game was long enough for its mid-game screenshot")
		yield* record("trades", trades)
		assert.ok(trades.refused > 0, "a bot declined the player's offer")
		assert.ok(trades.taken > 0, "a bot accepted the player's offer")
		assert.ok(trades.offered > 0, "a bot offered the player a trade")

		const labels = yield* p(() => page.locator("[data-slot=seat-summary] h2").allTextContents())

		assert.deepEqual(labels, ["Seat A (red)", "Seat B (blue) (bot)", "Seat C (orange) (bot)"])
		const supply = {}

		for (const bot of ["B", "C"]) {
			supply[bot] = yield* supplyOf(page, bot)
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

		const views = Array.filter(frames, Str.includes('"kind":"view"'))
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

/** A new tab of `context`, which holds seat `id`, with the views the room sends it. */
const openTab = (context, id = "A") =>
	Effect.gen(function* () {
		const page = yield* p(() => context.newPage())
		const views = []
		page.setDefaultTimeout(20000)
		page.on("pageerror", error => errors.push(`${id}: ${error.message}`))
		page.on("websocket", socket => {
			if (!Str.includes("/api/rooms/")(socket.url())) return
			socket.on("framereceived", ({ payload }) => {
				const frame = Schema.decodeSync(Schema.fromJsonString(Schema.Unknown))(String(payload))

				if (frame.kind === "view") views.push(frame)
			})
		})

		return { page, views }
	})

/** A player's own browser with one tab, on the page of a room it just created. */
const hostRoom = (browser, name) =>
	Effect.gen(function* () {
		const context = yield* p(() =>
			browser.newContext({
				viewport: { width: 1280, height: 900 },
				recordVideo: { dir: `${evidence}/${name}` },
			}),
		)

		const tab = yield* openTab(context)
		const { page } = tab
		yield* p(() => page.goto(`${origin}/`))
		yield* p(() => page.locator("#create-room").click())
		yield* p(() => page.waitForURL(/\/r\/[a-z0-9]+$/))
		yield* shows(page, '[aria-label="Seats"]', "Seat A: taken")

		return { ...tab, context, invite: page.url() }
	})

/** The time the player's own clock has left in `frame`. */
const leftIn = frame => frame.clocks[0].timer.left

/**
 * One player against two bots closes the only tab, first while a bot is
 * placing and then on the player's own clock. Nothing moves while it is
 * closed, and a new tab of the same browser finds the same decision with the
 * time it had left. Run it with a scale of 2, so the bots pause a second and
 * the tab closes between two of their moves.
 */
const pauseJourney = browser =>
	Effect.gen(function* () {
		const lobby = yield* hostRoom(browser, "pause")
		const { context, invite } = lobby
		const gone = 12000

		yield* record("room", { invite, seats: 1, bots: 2 })

		for (const row of ["Seat B: bot", "Seat C: bot"]) {
			yield* p(() => lobby.page.locator("#add-bot").click())
			yield* shows(lobby.page, '[aria-label="Seats"]', row)
		}

		yield* p(() =>
			lobby.page.getByRole("button", { name: "Start game with 3 seats", exact: true }).click(),
		)
		yield* p(() => lobby.page.locator("settle-board canvas").waitFor())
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
					progress: after.view.view.progress.kind,
					clocks: [before.clocks, after.clocks],
					shown: [clockBefore, clockAfter],
				})
				assert.equal(after.version, before.version, "the room made no move while nobody was there")
				assert.deepEqual(after.view, before.view)

				return { before, after, tab: back }
			})

		// Seat B's bot has placed its settlement and pauses before its road.
		yield* logShows(lobby.page, "^Seat B placed a settlement")
		const mid = yield* leaveAndReturn(lobby, "pause-bot-turn")
		assert.equal(mid.after.view.view.progress.seat, "B")
		assert.equal(mid.after.view.view.progress.kind, "waiting")
		assert.deepEqual(mid.after.clocks, mid.before.clocks)

		// The bots go on once the player is back, and hand over the player's second placement.
		yield* shows(
			mid.tab.page,
			"#clock-status",
			"^Seat A to place a settlement and road: \\d+ s left",
		)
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
		yield* p(() => own.tab.page.locator("settle-board canvas").waitFor())
		yield* placeCentral(own.tab.page)
		yield* logShows(own.tab.page, "^Seat A placed a settlement")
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
						data: { seat: "A" },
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
		yield* shows(kept.page, '[aria-label="Seats"]', "Seat B: bot")
		process.stdout.write(
			`PASS delete: the empty lobby was open after 25 s and answered no-room after ${answered - closed} ms; the one with its host connected remained\n`,
		)
		yield* p(() => left.context.close())
		yield* p(() => kept.context.close())
	})

/** What each frame of `views` after an action of seat B says of it: the seat, the kind, and whether a clock made it. */
const movesOfB = views =>
	Array.filter(
		Array.map(views, frame => frame.view.action?.value),
		action => action?.seat === "B",
	)

/** Plays the seat's whole turn with real clicks, moving the robber after a seven. */
const clickTurn = seat =>
	Effect.gen(function* () {
		const { page } = seat
		yield* p(() => page.locator("#roll:enabled").waitFor({ timeout: 60000 }))
		yield* act(page, () => page.getByRole("button", { name: "Roll dice", exact: true }).click())

		const rolled = yield* status(page)

		if (/rolled seven/.test(rolled)) yield* moveRobber(page, "canvas")
		yield* endTurnOf(seat)
	})

/**
 * A friend opens the invite link of a game of one player and two bots, takes
 * seat B from its bot and plays a turn. The host then removes them on their
 * own turn: the bot plays that turn, and the link seats them again. Run it
 * with a scale of 2, so the runner keeps ahead of the players' clocks.
 */
const joinJourney = browser =>
	Effect.gen(function* () {
		const host = { id: "A", ...(yield* hostRoom(browser, "join-host")) }
		yield* record("room", { invite: host.invite, seats: 1, bots: 2 })

		for (const row of ["Seat B: bot", "Seat C: bot"]) {
			yield* p(() => host.page.locator("#add-bot").click())
			yield* shows(host.page, '[aria-label="Seats"]', row)
		}

		yield* p(() =>
			host.page.getByRole("button", { name: "Start game with 3 seats", exact: true }).click(),
		)
		yield* p(() => host.page.locator("settle-board canvas").waitFor())

		for (let placed = 0; placed < 4; placed++) yield* placeCentral(host.page)
		yield* p(() => host.page.locator("#roll:enabled").waitFor({ timeout: 60000 }))

		const context = yield* p(() =>
			browser.newContext({
				viewport: { width: 1280, height: 900 },
				recordVideo: { dir: `${evidence}/join-friend` },
			}),
		)

		const friend = { id: "B", ...(yield* openTab(context, "B")) }
		const headings = page => p(() => page.locator("[data-slot=seat-summary] h2").allTextContents())
		const removeB = host.page.getByRole("button", { name: "Remove seat B", exact: true })

		const shot = (tab, name) =>
			p(() => tab.page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true }))

		/** Opens the invite link in the friend's browser, joins, and waits for the table. */
		const joins = Effect.gen(function* () {
			yield* p(() => friend.page.goto(host.invite))
			yield* p(() => friend.page.locator("#join-room").click())
			yield* p(() => friend.page.getByText("You are seat B", { exact: true }).waitFor())
			yield* p(() => friend.page.locator("settle-board canvas").waitFor())
			yield* shows(friend.page, "#status-banner [data-slot=connection]", "^Connected\\.$")
		})

		const botHeadings = yield* headings(host.page)
		assert.deepEqual(botHeadings, ["Seat A (red)", "Seat B (blue) (bot)", "Seat C (orange) (bot)"])
		const buttons = yield* p(() => removeB.count())
		assert.equal(buttons, 0, "a bot cannot be removed from a running game")
		const before = Option.getOrThrow(Array.last(host.views))
		const counts = yield* cardCounts(host.page)
		const logBefore = yield* logOf(host.page)

		yield* joins
		yield* logShows(host.page, "^A player took over seat B from its bot\\.$")
		yield* p(() => removeB.waitFor())
		const logAfter = yield* logOf(host.page)
		assert.deepEqual(
			logAfter,
			Array.takeRight([...logBefore, "A player took over seat B from its bot."], 10),
			"the change of hands is the only new line",
		)

		for (const tab of [host, friend]) {
			const shown = yield* headings(tab.page)
			assert.deepEqual(shown, ["Seat A (red)", "Seat B (blue)", "Seat C (orange) (bot)"])
			const hands = yield* cardCounts(tab.page)
			assert.deepEqual(hands, counts, "the friend holds the hand the bot held")
		}

		const first = Option.getOrThrow(Array.head(friend.views))
		assert.equal(first.version, before.version, "joining makes no new version of the game")
		assert.deepEqual([first.bots, first.overBots], [["C"], ["B"]])
		yield* assertPrivate([host, friend])

		const friendButtons = yield* p(() =>
			friend.page.getByRole("button", { name: /^Remove seat/ }).count(),
		)

		assert.equal(friendButtons, 0, "only the host may remove")
		yield* shot(host, "join-host-sees-friend")
		yield* shot(friend, "join-friend-seated")

		yield* clickTurn(host)
		yield* clickTurn(friend)
		yield* logShows(host.page, "^Seat B rolled")
		const ended = yield* logShows(host.page, "^Seat B ended turn")
		const moved = movesOfB(host.views)
		assert.ok(moved.length > 0, "the room accepted the friend's moves")
		yield* record("friend-turn", { ended, moves: moved })

		// Seat C's bot plays, then the host, and the friend's turn comes round again.
		yield* clickTurn(host)
		yield* p(() => friend.page.locator("#roll:enabled").waitFor({ timeout: 60000 }))
		const logPlayed = yield* logOf(host.page)
		const seen = host.views.length
		yield* p(() => removeB.click())
		yield* shows(friend.page, "#status-banner", "The host removed you from the room\\.")
		yield* logShows(host.page, "^The bot took seat B back\\.$", 60000, logPlayed)
		yield* shot(friend, "join-friend-removed")
		yield* shot(host, "join-bot-is-back")
		yield* logShows(host.page, "^Seat B rolled", 60000, logPlayed)
		const botEnded = yield* logShows(host.page, "^Seat B ended turn", 60000, logPlayed)
		const backHeadings = yield* headings(host.page)
		assert.deepEqual(backHeadings, botHeadings)

		const played = movesOfB(Array.drop(host.views, seen))
		assert.ok(played.length >= 2, "the bot rolled and ended the turn")
		assert.ok(
			Array.every(played, ({ auto }) => auto === false),
			"the bot's moves are its own, not a clock's",
		)
		yield* record("bot-turn", { ended: botEnded, moves: played })

		yield* p(() => host.page.locator("#roll:enabled").waitFor({ timeout: 60000 }))
		yield* joins
		const again = yield* headings(host.page)
		assert.deepEqual(again, ["Seat A (red)", "Seat B (blue)", "Seat C (orange) (bot)"])
		yield* clickTurn(host)
		yield* clickTurn(friend)
		yield* assertPrivate([host, friend])
		yield* shot(friend, "join-friend-returned")
		process.stdout.write(
			`PASS join: a friend took seat B from its bot mid-game and played a turn (${ended}); removed on their own turn, the bot finished it (${botEnded}); the link seated them in seat B again\n`,
		)
		yield* p(() => context.close())
		yield* p(() => host.context.close())
	})

const verify = Effect.acquireUseRelease(
	p(() =>
		chromium.launch({
			executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
			headless: true,
			args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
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
									: journey === "join"
										? joinJourney(browser)
										: journey === "delete"
											? deleteJourney(browser)
											: setupJourney(browser)
			assert.deepEqual(errors, [])
		}),
	browser => p(() => browser.close()),
)

Effect.runPromise(verify).catch(error => {
	process.stderr.write(`${error.stack ?? error}\n`)
	process.exitCode = 1
})
