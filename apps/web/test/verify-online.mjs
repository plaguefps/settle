import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { Array, Effect, Option, Random, Record, Schema, String as Str } from "effect"

const require = createRequire(import.meta.url)

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")

const origin = process.env.BOARD_TEST_ORIGIN || "http://localhost:5199"

const evidence = process.env.ONLINE_EVIDENCE || "/tmp/settle-online-evidence"

const journey = process.env.ONLINE_JOURNEY || "setup"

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

const sum = values => Array.reduce(values, 0, (total, value) => total + value)

const affords = (hand, cost) => Array.every(resources, r => hand[r] >= cost[r])

const status = page => p(() => page.locator("#setup-status, #turn-status").textContent())

/** The seat a status line opens with, as in `Seat B. Roll the dice.` */
const seatIn = text =>
	Option.map(Str.match(/^Seat ([A-D])/)(text), match => Array.getUnsafe(match, 1))

const ownHand = page =>
	p(() =>
		page.locator(".seat-summary dl").evaluate(dl => {
			const hand = {}

			for (const dt of dl.querySelectorAll("dt"))
				hand[String(dt.textContent)] = Number(dt.nextElementSibling.textContent)

			return hand
		}),
	)

/** Every seat's card total as one tab shows it: its own resources, and counts for the rest. */
const cardCounts = page =>
	p(() =>
		page.locator(".seat-summary").evaluateAll(panels => {
			const counts = {}

			for (const panel of panels) {
				// oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
				const id = String(panel.getAttribute("aria-label")).slice(5, 6)
				let total = 0

				for (const dd of panel.querySelectorAll("dd")) total += Number(dd.textContent)

				for (const count of panel.querySelectorAll(".hand-count"))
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
				seat.page.locator(".seat-summary").evaluateAll(panels => {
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
	".seat-summaries",
	'[aria-label="Game log"]',
	'[aria-label="Development cards"]',
	".trade-controls",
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

const piecesOf = page => p(() => page.locator(".owned-pieces").allTextContents())

/** Waits until every tab shows the pieces the first tab shows. */
const sync = seats =>
	Effect.gen(function* () {
		const pieces = yield* piecesOf(seats[0].page)
		const reference = Array.join(pieces, "|")

		for (const seat of Array.drop(seats, 1))
			yield* p(() =>
				seat.page.waitForFunction(expected => {
					let shown = ""

					for (const piece of document.querySelectorAll(".owned-pieces"))
						shown += `${shown === "" ? "" : "|"}${String(piece.textContent)}`

					return shown === expected
				}, reference),
			)
	})

/** `prepare` runs on each seat's fresh context before its page opens. */
const openRoom = (browser, count, prepare = () => Effect.void) =>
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

			const seat = { id, context }
			yield* prepare(seat)
			const page = yield* p(() => context.newPage())
			page.setDefaultTimeout(20000)
			page.on("pageerror", error => errors.push(`${id}: ${error.message}`))
			seat.page = page
			seats.push(seat)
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
			yield* p(() => seat.page.locator(".you").waitFor())
			const you = yield* p(() => seat.page.locator(".you").textContent())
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

const supplies = page => p(() => page.locator(".supply").allTextContents())

const placeEnabled = page =>
	p(() =>
		page.waitForFunction(
			() => document.querySelector(".placement-controls button").disabled === false,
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
					page.locator(".placement-controls button").evaluate(button => {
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
				page.locator(`.seat-summary[aria-label^="Seat ${actor.id} "] .owned-pieces`).textContent(),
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
		process.stdout.write(`PASS online ${count}-seat setup by ${input}, one cookie jar per seat\n`)
	})

const discardAll = seats =>
	Effect.gen(function* () {
		for (;;) {
			const text = yield* status(seats[0].page)
			const owed = Str.match(/Seat ([A-D]) must discard/)(text)

			if (Option.isNone(owed)) return

			const seat = Option.getOrThrow(
				Array.findFirst(seats, candidate => candidate.id === owed.value[1]),
			)

			yield* p(() => seat.page.locator("#discard-brick").waitFor())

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
					`PASS online ${count}-seat seven: discards in each owing tab, ${count === 3 ? "canvas" : "keyboard"} robber, victim, next roll\n`,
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
				process.stdout.write("PASS online topology toggle and 360px layout\n")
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
	p(() => page.locator(`.seat-summary[aria-label^="Seat ${id} "] .supply`).textContent()).pipe(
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

/** Reveals or hides the development hand and waits until the tab shows the toggled button. */
const toggleHand = (page, button, shown) =>
	Effect.gen(function* () {
		yield* p(() => button.click())
		yield* p(() => page.getByRole("button", { name: shown, exact: true }).waitFor())
	})

const usable = button =>
	Effect.gen(function* () {
		const present = yield* p(() => button.count())
		const enabled = present > 0 ? yield* p(() => button.isEnabled()) : false

		return enabled === true
	})

const playCard = (seat, tally) =>
	Effect.gen(function* () {
		const page = seat.page
		const reveal = page.getByRole("button", { name: `Reveal seat ${seat.id} development hand` })
		const revealable = yield* p(() => reveal.count())

		if (revealable === 0) return
		yield* toggleHand(page, reveal, "Hide development hand")

		for (const card of ["knight", "road-building", "monopoly", "year-of-plenty"]) {
			const play = page.getByRole("button", { name: `Play ${card}`, exact: true })
			const choose = page.getByRole("button", { name: `Choose ${card}`, exact: true })

			if (yield* usable(play)) {
				yield* act(page, () => play.click())
				yield* record("play", { seat: seat.id, card })
				tally.plays.push(card)

				if (card === "knight") yield* moveRobber(page, "selector")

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

		const hide = page.getByRole("button", { name: "Hide development hand" })
		const hidable = yield* p(() => hide.count())

		if (hidable > 0) yield* toggleHand(page, hide, `Reveal seat ${seat.id} development hand`)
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

const gameJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3)

		for (let step = 0; step < 12; step++) {
			const actor = yield* actorOf(seats)
			const option = yield* bestOption(actor.page)
			yield* p(() => actor.page.locator("#placement-target").selectOption(option.value))
			yield* act(actor.page, () => actor.page.locator(".placement-controls button").click())
			yield* record("placement", { seat: actor.id, target: option.value, label: option.label })
			yield* sync(seats)
		}

		yield* p(() => seats[0].page.screenshot({ path: `${evidence}/game-setup.png`, fullPage: true }))

		const tally = {
			turns: 0,
			sevens: 0,
			exchanges: 0,
			purchases: 0,
			freeRoads: 0,
			plays: [],
			builds: { road: 0, settlement: 0, city: 0 },
		}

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

			const ready = yield* status(page)

			if (/Build, trade or end turn/.test(ready)) yield* playCard(actor, tally)

			if (yield* won(seats)) break
			yield* actions(actor, tally)

			if (yield* won(seats)) break
			yield* act(page, () => page.getByRole("button", { name: "End turn", exact: true }).click())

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
			`PASS online 3-seat game to a win in ${tally.turns + 1} turns: ${announcement} ${toJson(tally)}\n`,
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
			const role = yield* p(() => page.evaluate(() => document.activeElement?.getAttribute("role")))

			if (role === "checkbox") return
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

const proposeTrade = (from, to, give, receive) =>
	Effect.gen(function* () {
		const page = from.page
		yield* p(() =>
			page.getByRole("button", { name: `Propose as seat ${from.id} to seat ${to.id}` }).click(),
		)
		yield* p(() => page.locator(`#trade-give-${give}`).fill("1"))
		yield* p(() => page.locator(`#trade-receive-${receive}`).fill("1"))
		yield* act(page, () => page.getByRole("button", { name: "Send offer" }).click())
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
			const owed = Str.match(/Seat ([A-D]) must discard/)(text)

			if (Option.isNone(owed)) break

			const seat = Option.getOrThrow(
				Array.findFirst(seats, candidate => candidate.id === owed.value[1]),
			)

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
			yield* act(actor.page, () => actor.page.locator(".placement-controls button").click())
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

			const reveal = page.getByRole("button", { name: `Reveal seat ${actor.id} development hand` })

			if (Option.isNone(proof.plenty) && (yield* usable(reveal))) {
				yield* toggleHand(page, reveal, "Hide development hand")

				if (yield* usable(page.locator("#development-open-play-year-of-plenty"))) {
					const plenty = yield* keyboardPlenty(seats, actor)
					proof.plenty = Option.some(plenty)
					yield* logged(seats, "played", new RegExp(`^Seat ${actor.id} played year-of-plenty\\.$`))
				}
			}

			for (let i = 0; i < 8; i++) {
				const hand = yield* ownHand(page)
				const buy = page.locator("#buy-development")

				if (affords(hand, costs.development) && (yield* usable(buy))) {
					yield* act(page, () => buy.click())

					const bought = yield* logged(
						seats,
						"purchase",
						new RegExp(`^Seat ${actor.id} bought a development card\\.`),
					)

					proof.purchase = Option.some(bought)

					for (const seat of seats) {
						assert.equal(
							bought[seat.id],
							seat === actor
								? `Seat ${actor.id} bought a development card. Reveal your hand to inspect it.`
								: `Seat ${actor.id} bought a development card.`,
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

			if (/Build, trade or end turn/.test(status_))
				yield* act(page, () => page.getByRole("button", { name: "End turn", exact: true }).click())
		}

		yield* assertPrivate(seats)
		assert.ok(Option.isSome(proof.seven), "a seven with discards was resolved by keyboard")
		assert.ok(Option.isSome(proof.offers), "declined, cancelled and accepted offers were logged")
		assert.ok(Option.isSome(proof.plenty), "a Year of Plenty was played by keyboard")
		assert.ok(Option.isSome(proof.exchange), "an exchange was logged")
		assert.ok(Option.isSome(proof.purchase), "a purchase was logged")
		process.stdout.write("PASS online parity: keyboard focus and every tab's log\n")
		yield* closeRoom(seats)
	})

/**
 * Proxies a seat's room socket so the journey can hold the frames the room
 * sends it, as a slow network would, and release them in order.
 */
const holdable = seat =>
	p(() =>
		seat.context.routeWebSocket(/\/api\/rooms\//, ws => {
			const server = ws.connectToServer()
			seat.socket = ws
			seat.held = false
			seat.queue = []
			ws.onMessage(message => server.send(message))
			server.onMessage(message => {
				if (seat.held === true) seat.queue.push(message)
				else ws.send(message)
			})
			ws.onClose((code, reason) => server.close({ code, reason }))
			server.onClose((code, reason) => ws.close({ code, reason }))
		}),
	)

const hold = seat =>
	Effect.sync(() => {
		seat.held = true
	})

const release = seat =>
	Effect.sync(() => {
		seat.held = false

		for (const message of seat.queue.splice(0)) seat.socket.send(message)
	})

/** What a player sees of their drafts: each draft field's value, the focused element, and the turn status. */
const draftState = page =>
	p(() =>
		page.evaluate(() => {
			const fields = {}

			for (const field of document.querySelectorAll(
				'input[id^="trade-"], input[id^="discard-"], #development-choice',
			))
				fields[field.id] = field.value

			const active = document.activeElement ?? document.body

			return {
				focus:
					active === document.body
						? "body"
						: active.id === ""
							? // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
								`${active.tagName.toLowerCase()}:${String(active.textContent).trim()}`
							: `#${active.id}`,
				fields,
				// oxlint-disable-next-line effecttsgo/prefer-effect-string -- Runs in the page, where effect is not loaded.
				status: String(document.querySelector("#turn-status")?.textContent),
			}
		}),
	)

const typeInto = (page, id, value) =>
	Effect.gen(function* () {
		yield* tabTo(page, id)
		yield* p(() => page.keyboard.press("Control+A"))
		yield* p(() => page.keyboard.type(value))
	})

const press = (page, name) =>
	Effect.gen(function* () {
		yield* tabToButton(page, name)
		yield* p(() => page.keyboard.press("Enter"))
	})

/** Opens a proposal from `from` to `to` by keyboard and types give 1 `give`, request 1 of another resource. */
const draftOffer = (from, to, give) =>
	Effect.gen(function* () {
		yield* press(from.page, `Propose as seat ${from.id} to seat ${to.id}`)
		yield* waitFocus(from.page, "trade-give-lumber")
		const receive = Option.getOrThrow(Array.findFirst(resources, r => r !== give))
		yield* typeInto(from.page, `trade-give-${give}`, "1")
		yield* typeInto(from.page, `trade-receive-${receive}`, "1")

		return { give, receive }
	})

/** Drafts and sends an offer by keyboard, then waits until the recipient's tab shows it. */
const offerByKeyboard = (from, to) =>
	Effect.gen(function* () {
		const hand = yield* ownHand(from.page)
		const give = most(hand)
		yield* draftOffer(from, to, give)
		yield* tabToButton(from.page, "Send offer")
		yield* act(from.page, () => from.page.keyboard.press("Enter"))
		yield* p(() => to.page.getByRole("button", { name: `Decline as seat ${to.id}` }).waitFor())
	})

/** The recipient, holding focus on its Decline, declines by keyboard. */
const declineFocused = to =>
	Effect.gen(function* () {
		yield* waitFocus(to.page, "trade-close-recipient")
		yield* act(to.page, () => to.page.keyboard.press("Enter"))
	})

/** One action by the active seat that leaves the other seats' choices as they were: a purchase or an exchange. */
const quietAction = actor =>
	Effect.gen(function* () {
		const page = actor.page

		if (yield* usable(page.locator("#buy-development"))) {
			yield* tabTo(page, "buy-development")
			yield* act(page, () => page.keyboard.press("Enter"))

			return Option.some(new RegExp(`^Seat ${actor.id} bought a development card`))
		}

		const offered = yield* p(() =>
			page.locator("#maritime-pair option:not([value='']):not([disabled])").count(),
		)

		if (offered === 0) return Option.none()
		yield* tabTo(page, "maritime-pair")
		yield* p(() => page.keyboard.press("ArrowDown"))
		yield* p(() =>
			page.waitForFunction(() => document.querySelector("#maritime-pair").value !== ""),
		)
		yield* tabToButton(page, "Exchange cards")
		yield* act(page, () => page.keyboard.press("Enter"))

		return Option.some(new RegExp(`^Seat ${actor.id} traded `))
	})

const waitLog = (page, pattern) =>
	p(() =>
		page.waitForFunction(source => {
			for (const line of document.querySelectorAll('[aria-label="Game log"] p'))
				if (new RegExp(source).test(String(line.textContent))) return true

			return false
		}, pattern.source),
	)

const waitStatus = (page, pattern) =>
	p(() =>
		page.waitForFunction(
			source =>
				new RegExp(source).test(String(document.querySelector("#turn-status")?.textContent)),
			pattern.source,
		),
	)

const holds = hand => sum(Record.values(hand)) > 0

/**
 * The five measured cases and the surviving drafts, by keyboard in three
 * tabs. `next` proposes to the active seat, `third` is the remaining seat.
 */
const draftCases = {
	"case 5: a withdrawn offer moves its recipient's focus to the status": ({ actor, third }) =>
		Effect.gen(function* () {
			const hand = yield* ownHand(actor.page)

			if (!holds(hand)) return Option.none()
			yield* offerByKeyboard(actor, third)
			yield* waitFocus(third.page, "trade-close-recipient")
			const before = yield* draftState(third.page)
			yield* press(actor.page, `Cancel as seat ${actor.id}`)
			yield* waitFocus(third.page, "turn-status")
			const after = yield* draftState(third.page)
			assert.equal(before.focus, "#trade-close-recipient")
			assert.equal(after.focus, "#turn-status")

			return Option.some({ seat: third.id, before, after })
		}),
	"case 1: a third seat's draft closes when the active seat offers someone else": ({
		actor,
		next,
		third,
	}) =>
		Effect.gen(function* () {
			const hand = yield* ownHand(actor.page)

			if (!holds(hand)) return Option.none()
			yield* draftOffer(next, actor, "lumber")
			const before = yield* draftState(next.page)
			yield* offerByKeyboard(actor, third)
			yield* waitFocus(next.page, "turn-status")
			const after = yield* draftState(next.page)
			assert.match(
				after.status,
				new RegExp(
					`Your trade offer to seat ${actor.id} closed because seat ${actor.id} offered seat ${third.id} a trade, and no one else may propose while it is open\\.$`,
				),
			)
			assert.deepEqual(after.fields, {})
			yield* press(actor.page, `Cancel as seat ${actor.id}`)
			yield* waitFocus(third.page, "turn-status")

			return Option.some({ seat: next.id, before, after })
		}),
	"case 2: the active seat's draft closes when an offer reaches it, and focus lands on that offer":
		({ actor, next, third }) =>
			Effect.gen(function* () {
				const hand = yield* ownHand(next.page)

				if (!holds(hand)) return Option.none()
				yield* draftOffer(actor, third, "lumber")
				const before = yield* draftState(actor.page)
				yield* offerByKeyboard(next, actor)
				yield* waitFocus(actor.page, "trade-close-recipient")
				const after = yield* draftState(actor.page)
				assert.match(
					after.status,
					new RegExp(
						`Your trade offer to seat ${third.id} closed because seat ${next.id} offered you a trade\\.$`,
					),
				)

				yield* declineFocused(actor)

				return Option.some({ seat: actor.id, before, after })
			}),
	"case 3: a card choice closes when an offer reaches its seat, and focus lands on that offer": ({
		actor,
		next,
	}) =>
		Effect.gen(function* () {
			const hand = yield* ownHand(next.page)

			if (!holds(hand)) return Option.none()
			const page = actor.page
			const reveal = page.getByRole("button", { name: `Reveal seat ${actor.id} development hand` })

			if (yield* usable(reveal)) {
				yield* press(page, `Reveal seat ${actor.id} development hand`)
				yield* p(() => page.getByRole("button", { name: "Hide development hand" }).waitFor())
			}

			let card = ""

			for (const kind of ["monopoly", "year-of-plenty"]) {
				const offered = yield* usable(page.locator(`#development-open-play-${kind}`))

				if (card === "" && offered) card = kind
			}

			if (card === "") return Option.none()
			yield* tabTo(page, `development-open-play-${card}`)
			yield* p(() => page.keyboard.press("Enter"))
			yield* waitFocus(page, "development-choice")
			const first = yield* p(() => page.locator("#development-choice").inputValue())
			yield* p(() => page.keyboard.press("ArrowDown"))
			yield* p(() =>
				page.waitForFunction(
					first => document.querySelector("#development-choice").value !== first,
					first,
				),
			)
			const before = yield* draftState(page)
			yield* offerByKeyboard(next, actor)
			yield* waitFocus(page, "trade-close-recipient")
			const after = yield* draftState(page)
			assert.match(
				after.status,
				new RegExp(`Your ${card} choice closed because seat ${next.id} offered you a trade\\.$`),
			)
			yield* declineFocused(actor)

			return Option.some({ seat: actor.id, card, before, after })
		}),
	"survives: a typed offer keeps its text, caret and focus through the active seat's purchase or exchange, then is accepted":
		({ seats, actor, next }) =>
			Effect.gen(function* () {
				const hand = yield* ownHand(next.page)

				if (!holds(hand)) return Option.none()
				const { give, receive } = yield* draftOffer(next, actor, most(hand))
				const before = yield* draftState(next.page)
				const logged_ = yield* quietAction(actor)

				if (Option.isNone(logged_)) {
					yield* press(next.page, `Propose as seat ${next.id} to seat ${actor.id}`)

					return Option.none()
				}

				yield* waitLog(next.page, logged_.value)
				const after = yield* draftState(next.page)
				assert.deepEqual(after.fields, before.fields)
				assert.equal(after.focus, before.focus)
				assert.equal(after.focus, `#trade-receive-${receive}`)
				yield* p(() => next.page.keyboard.type("2"))

				const typed = yield* draftState(next.page)
				assert.equal(typed.fields[`trade-receive-${receive}`], "12")
				yield* tabToButton(next.page, "Send offer")
				yield* act(next.page, () => next.page.keyboard.press("Enter"))

				const sent = yield* logged(
					seats,
					"preserved offer",
					new RegExp(
						`^Seat ${next.id} offered seat ${actor.id} give 1 ${give}; request 12 ${receive}\\.$`,
					),
				)

				yield* declineFocused(actor)

				return Option.some({ seat: next.id, before, after, typed, accepted: sent[next.id] })
			}),
	"survives: an offer the room refused as stale keeps its text, says so, and is accepted when sent again":
		({ seats, actor, next }) =>
			Effect.gen(function* () {
				const hand = yield* ownHand(next.page)

				if (!holds(hand)) return Option.none()
				const { give, receive } = yield* draftOffer(next, actor, most(hand))
				yield* hold(next)
				const logged_ = yield* quietAction(actor)

				if (Option.isNone(logged_)) {
					yield* release(next)
					yield* press(next.page, `Propose as seat ${next.id} to seat ${actor.id}`)

					return Option.none()
				}

				yield* waitLog(actor.page, logged_.value)
				yield* tabToButton(next.page, "Send offer")
				yield* p(() => next.page.keyboard.press("Enter"))
				const before = yield* draftState(next.page)
				yield* release(next)
				yield* waitStatus(next.page, /Your draft is kept; check it and send it again\.$/)
				const after = yield* draftState(next.page)
				assert.deepEqual(after.fields, before.fields)
				assert.equal(after.focus, "#turn-status")
				yield* tabToButton(next.page, "Send offer")
				yield* act(next.page, () => next.page.keyboard.press("Enter"))

				const sent = yield* logged(
					seats,
					"resent offer",
					new RegExp(
						`^Seat ${next.id} offered seat ${actor.id} give 1 ${give}; request 1 ${receive}\\.$`,
					),
				)

				yield* declineFocused(actor)

				return Option.some({ seat: next.id, before, after, accepted: sent[next.id] })
			}),
	"case 4: an offer sent as the turn ends is refused, its draft closes, and focus lands on the roll":
		({ actor, next }) =>
			Effect.gen(function* () {
				yield* draftOffer(next, actor, "lumber")
				yield* hold(next)
				yield* tabToButton(actor.page, "End turn")
				yield* act(actor.page, () => actor.page.keyboard.press("Enter"))
				yield* tabToButton(next.page, "Send offer")
				yield* p(() => next.page.keyboard.press("Enter"))
				const before = yield* draftState(next.page)
				yield* release(next)
				yield* waitFocus(next.page, "roll")
				const after = yield* draftState(next.page)
				assert.match(
					after.status,
					new RegExp(
						`^Seat ${next.id}\\. Roll the dice\\.Your trade offer to seat ${actor.id} closed because seat ${actor.id} ended the turn\\.Another action reached the room first, so yours was not applied\\. Choose a current action\\.$`,
					),
				)

				return Option.some({ seat: next.id, before, after })
			}),
}

const draftsJourney = browser =>
	Effect.gen(function* () {
		const seats = yield* openRoom(browser, 3, holdable)

		for (let step = 0; step < 12; step++) {
			const actor = yield* actorOf(seats)
			const option = yield* bestOption(actor.page)
			yield* p(() => actor.page.locator("#placement-target").selectOption(option.value))
			yield* act(actor.page, () => actor.page.locator(".placement-controls button").click())
			yield* sync(seats)
		}

		const proven = {}

		for (let turn = 0; turn < 400; turn++) {
			if (Record.size(proven) === Record.size(draftCases) || (yield* won(seats))) break
			const actor = yield* actorOf(seats)
			const page = actor.page

			if ((yield* p(() => page.locator("#roll").count())) > 0) {
				yield* act(page, () => page.getByRole("button", { name: "Roll dice", exact: true }).click())

				const rolled = yield* status(page)

				if (/rolled seven/.test(rolled)) {
					yield* discardAll(seats)
					yield* p(() =>
						page.locator("#placement-target option").nth(1).waitFor({ state: "attached" }),
					)
					yield* moveRobber(page, "selector")
				}
			}

			const acting = yield* status(page)

			if (!/Build, trade or end turn/.test(acting)) continue

			const next = Option.getOrThrow(
				Array.findFirst(seats, seat => seat.id === ids[(ids.indexOf(actor.id) + 1) % seats.length]),
			)

			const third = Option.getOrThrow(
				Array.findFirst(seats, seat => seat !== actor && seat !== next),
			)

			let ended = false

			for (const [name, run] of Record.toEntries(draftCases)) {
				if (name in proven) continue
				const result = yield* run({ seats, actor, next, third })

				if (Option.isNone(result)) continue
				proven[name] = result.value
				yield* record("draft-case", { name, ...result.value })
				process.stdout.write(`PASS ${name}\n`)

				if (Str.startsWith("case 4")(name)) {
					ended = true
					break
				}
			}

			if (ended) continue

			for (let i = 0; i < 8; i++) {
				const hand = yield* ownHand(page)
				const buy = page.locator("#buy-development")

				if (affords(hand, costs.development) && (yield* usable(buy))) {
					yield* act(page, () => buy.click())
					continue
				}

				if (!(yield* exchange(page, hand, costs.development))) break
			}

			yield* act(page, () => page.getByRole("button", { name: "End turn", exact: true }).click())
		}

		for (const name of Record.keys(draftCases)) assert.ok(name in proven, `proved: ${name}`)
		yield* assertPrivate(seats)
		process.stdout.write("PASS online drafts: every case by keyboard in three tabs\n")
		yield* closeRoom(seats)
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
					: journey === "drafts"
						? draftsJourney(browser)
						: setupJourney(browser)
			assert.deepEqual(errors, [])
		}),
	browser => p(() => browser.close()),
)

Effect.runPromise(verify).catch(error => {
	process.stderr.write(`${error.stack ?? error}\n`)
	process.exitCode = 1
})
