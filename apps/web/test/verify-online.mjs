import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { Array, Effect } from "effect"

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

const costs = {
	road: { lumber: 1, brick: 1 },
	settlement: { lumber: 1, brick: 1, wool: 1, grain: 1 },
	city: { grain: 2, ore: 3 },
	development: { wool: 1, grain: 1, ore: 1 },
}

const errors = []

const p = thunk => Effect.promise(thunk)

const record = (event, detail) =>
	Effect.sync(() => process.stdout.write(`${JSON.stringify({ event, ...detail })}\n`))

const empty = () => ({ lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 })

const affords = (hand, cost) => Array.every(resources, r => hand[r] >= (cost[r] ?? 0))

const status = page => p(() => page.locator("#setup-status, #turn-status").textContent())

const seatIn = text => text.match(/^Seat ([A-D])/)?.[1]

const ownHand = page =>
	p(() =>
		page.locator(".seat-summary dl").evaluate(dl => {
			const hand = {}

			for (const dt of dl.querySelectorAll("dt"))
				hand[dt.textContent] = Number(dt.nextElementSibling.textContent)

			return hand
		}),
	)

/** Every seat's card total as one tab shows it: its own resources, and counts for the rest. */
const cardCounts = page =>
	p(() =>
		page.locator(".seat-summary").evaluateAll(panels =>
			Object.fromEntries(
				panels.map(panel => {
					const id = panel.getAttribute("aria-label").slice(5, 6)
					const dl = panel.querySelector("dl")

					return [
						id,
						dl
							? [...dl.querySelectorAll("dd")].reduce((sum, dd) => sum + Number(dd.textContent), 0)
							: Number(panel.querySelector(".hand-count").textContent.split(" ")[0]),
					]
				}),
			),
		),
	)

/** Each tab shows exactly one resource list, its own seat's. */
const assertPrivate = seats =>
	Effect.gen(function* () {
		for (const seat of seats) {
			const own = yield* p(() =>
				seat.page
					.locator(".seat-summary")
					.evaluateAll(panels =>
						panels
							.filter(panel => panel.querySelector("dl"))
							.map(panel => panel.getAttribute("aria-label")),
					),
			)

			assert.equal(own.length, 1, `seat ${seat.id} sees one resource list`)
			assert.ok(
				own[0].startsWith(`Seat ${seat.id} `),
				`seat ${seat.id} sees only its own resources`,
			)
		}
	})

/** Everything an accepted or rejected action can change in the acting tab. */
const signature = page =>
	p(() =>
		page.evaluate(() =>
			[
				"#setup-status",
				"#turn-status",
				".seat-summaries",
				'[aria-label="Game log"]',
				'[aria-label="Development cards"]',
				".trade-controls",
			]
				.map(selector => document.querySelector(selector)?.textContent ?? "")
				.join("|"),
		),
	)

const busySelector =
	"#roll:disabled, #maritime-pair:disabled, #placement-target:disabled, [id^=victim-]:disabled, input[id^=discard-]:disabled"

/** Runs one input in `page`, then waits for the room's answer to render and the tab to accept input again. */
const act = (page, input) =>
	Effect.gen(function* () {
		const before = yield* signature(page)
		yield* p(input)
		yield* p(() =>
			page.waitForFunction(
				([before, busy]) =>
					[
						"#setup-status",
						"#turn-status",
						".seat-summaries",
						'[aria-label="Game log"]',
						'[aria-label="Development cards"]',
						".trade-controls",
					]
						.map(selector => document.querySelector(selector)?.textContent ?? "")
						.join("|") !== before && document.querySelector(busy) === null,
				[before, busySelector],
			),
		)
	})

const piecesOf = page => p(() => page.locator(".owned-pieces").allTextContents())

const sync = seats =>
	Effect.gen(function* () {
		const reference = (yield* piecesOf(seats[0].page)).join("|")

		for (const seat of seats.slice(1))
			yield* p(() =>
				seat.page.waitForFunction(
					expected =>
						[...document.querySelectorAll(".owned-pieces")]
							.map(piece => piece.textContent)
							.join("|") === expected,
					reference,
				),
			)
	})

const openRoom = (browser, count) =>
	Effect.gen(function* () {
		const seats = []

		for (const id of ids.slice(0, count)) {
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
		yield* p(() => host.goto(`${origin}/online`))
		yield* p(() => host.locator("#create-room").click())
		yield* p(() => host.waitForURL(/\/r\/[a-z0-9]+$/))
		const invite = host.url()
		yield* record("room", { invite, seats: count })

		for (const seat of seats.slice(1)) {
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
		const text = yield* status(seats[0].page)
		const id = seatIn(text)
		assert.ok(id, `a seat acts: ${text}`)

		return seats.find(seat => seat.id === id)
	})

const canvasPoint = (page, id) =>
	Effect.gen(function* () {
		yield* p(() => page.locator("settle-board").scrollIntoViewIfNeeded())
		const bounds = yield* p(() => page.locator("settle-board canvas").boundingBox())
		const scale = Math.min(bounds.width / 720, bounds.height / 660)

		if (id.startsWith("h:")) {
			const [q, r] = id.slice(2).split(":").map(Number)

			return {
				x: bounds.x + bounds.width / 2 + (Math.sqrt(3) / 2) * 58 * (2 * q + r) * scale,
				y: bounds.y + bounds.height / 2 + 29 * 3 * r * scale,
			}
		}

		const vertices = [...id.matchAll(/v:(-?\d+):(-?\d+)/g)].map(match => ({
			x: ((Number(match[1]) * Math.sqrt(3)) / 2) * 58,
			y: Number(match[2]) * 29,
		}))

		return {
			x:
				bounds.x +
				bounds.width / 2 +
				(vertices.reduce((sum, v) => sum + v.x, 0) / vertices.length) * scale,
			y:
				bounds.y +
				bounds.height / 2 +
				(vertices.reduce((sum, v) => sum + v.y, 0) / vertices.length) * scale,
		}
	})

const tabTo = (page, id) =>
	Effect.gen(function* () {
		for (let i = 0; i < 40; i++) {
			const focused = yield* p(() => page.evaluate(() => document.activeElement?.id ?? ""))

			if (focused === id) return
			yield* p(() => page.keyboard.press("Tab"))
		}

		assert.fail(`Could not tab to ${id}`)
	})

const supplies = page => p(() => page.locator(".supply").allTextContents())

const placeSetup = (seats, count, input) =>
	Effect.gen(function* () {
		const totals = Object.fromEntries(ids.slice(0, count).map(id => [id, empty()]))

		for (let step = 0; step < count * 4; step++) {
			const actor = yield* actorOf(seats)
			const page = actor.page
			yield* p(() => page.locator("#placement-target option").nth(1).waitFor({ state: "attached" }))

			for (const other of seats.filter(seat => seat !== actor)) {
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
				yield* p(() =>
					page.waitForFunction(
						() => document.querySelector(".placement-controls button").disabled === false,
					),
				)
				yield* p(() => page.keyboard.press("Tab"))
				const button = yield* p(() => page.locator(":focus").textContent())
				assert.match(button, /^Place /)
				yield* act(page, () => page.keyboard.press(step % 2 === 0 ? "Enter" : "Space"))
			} else if (step === 1) {
				yield* p(() => page.locator("#placement-target").selectOption(target))
				yield* p(() =>
					page.waitForFunction(
						() => document.querySelector(".placement-controls button").disabled === false,
					),
				)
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

			const next = step === count * 4 - 1 ? undefined : yield* actorOf(seats)

			const focus =
				next === undefined ? "roll" : next === actor ? "placement-target" : "setup-status"

			yield* p(() => page.waitForFunction(id => document.activeElement?.id === id, focus))

			const owned = yield* p(() =>
				page.locator(`.seat-summary[aria-label^="Seat ${actor.id} "] .owned-pieces`).textContent(),
			)
			assert.ok(owned.includes(target), `seat ${actor.id} owns ${target}`)

			for (const seat of seats) {
				const hand = yield* ownHand(seat.page)
				assert.deepEqual(hand, totals[seat.id], `seat ${seat.id}'s own grants at step ${step}`)
				const counts = yield* cardCounts(seat.page)

				for (const id of Object.keys(totals))
					assert.equal(
						counts[id],
						resources.reduce((sum, r) => sum + totals[id][r], 0),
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
		assert.equal(yield* status(host), "Seat A. Roll the dice.")

		for (const seat of seats) {
			assert.equal(yield* p(() => seat.page.locator("#placement-target").count()), 0)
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
			const owed = text.match(/Seat ([A-D]) must discard/)

			if (!owed) return
			const seat = seats.find(candidate => candidate.id === owed[1])
			yield* p(() => seat.page.locator("#discard-brick").waitFor())

			const fields = yield* p(() =>
				seat.page
					.locator('input[id^="discard-"]')
					.evaluateAll(inputs => inputs.map(input => ({ id: input.id, max: Number(input.max) }))),
			)

			let remaining = Math.floor(fields.reduce((sum, field) => sum + field.max, 0) / 2)

			for (const field of [...fields].sort((a, b) => b.max - a.max)) {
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
		const index = 1 + Math.floor(Math.random() * (options - 1))
		yield* p(() => page.locator("#placement-target").selectOption({ index }))
		const target = yield* p(() => page.locator("#placement-target").inputValue())

		if (input === "canvas") {
			yield* p(() => page.locator("#placement-target").selectOption(""))
			const point = yield* canvasPoint(page, target)
			yield* act(page, () => page.mouse.click(point.x, point.y))
		} else if (input === "keyboard") {
			yield* p(() => page.locator("#placement-target").focus())
			yield* p(() => page.keyboard.press("Tab"))
			yield* act(page, () => page.keyboard.press("Enter"))
		} else yield* act(page, () => page.getByRole("button", { name: "Move robber to hex" }).click())

		const victims = page.getByRole("button", { name: /^Steal from seat/ })

		if ((yield* p(() => victims.count())) > 0) yield* act(page, () => victims.first().click())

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
				assert.deepEqual(yield* cardCounts(seats[0].page), before, "a seven pays no one")
				yield* discardAll(seats)
				yield* p(() =>
					page.locator("#placement-target option").nth(1).waitFor({ state: "attached" }),
				)
				yield* moveRobber(page, count === 3 ? "canvas" : "keyboard")
				yield* p(() => page.getByRole("button", { name: "End turn", exact: true }).waitFor())
				assert.equal(
					yield* p(() => page.locator("#roll").count()),
					0,
					"a seven resolves without a reroll",
				)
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

const pips = label =>
	[...label.matchAll(/(forest|pasture|fields|hills|mountains) (\d+)/g)].reduce(
		(sum, match) => sum + 6 - Math.abs(7 - Number(match[2])),
		0,
	) + new Set([...label.matchAll(/(forest|pasture|fields|hills|mountains)/g)].map(m => m[1])).size

const bestOption = page =>
	p(() =>
		page
			.locator("#placement-target option")
			.evaluateAll(options =>
				options.slice(1).map(option => ({ value: option.value, label: option.textContent })),
			),
	).pipe(
		Effect.map(options =>
			options.reduce((best, option) => (pips(option.label) > pips(best.label) ? option : best)),
		),
	)

const targetsFor = (page, kind) =>
	Effect.gen(function* () {
		yield* p(() => page.locator("#build-kind").selectOption(kind))
		yield* p(() =>
			page.waitForFunction(
				kind =>
					document.querySelector('label[for="placement-target"]')?.textContent === `${kind} target`,
				kind,
			),
		)

		return (yield* p(() => page.locator("#placement-target option").count())) - 1
	})

const supplyOf = (page, id) =>
	p(() => page.locator(`.seat-summary[aria-label^="Seat ${id} "] .supply`).textContent()).pipe(
		Effect.map(text => {
			const [, settlements, roads, cities] = text.match(
				/(\d+) settlements, (\d+) roads, (\d+) cities/,
			)

			return { settlements: Number(settlements), roads: Number(roads), cities: Number(cities) }
		}),
	)

const won = seats =>
	Effect.gen(function* () {
		for (const seat of seats) if (/ wins with /.test(yield* status(seat.page))) return true

		return false
	})

const freeRoads = (page, tally) =>
	Effect.gen(function* () {
		for (let i = 0; i < 2; i++) {
			if (!/Place free roads/.test(yield* status(page))) return
			yield* p(() => page.locator("#placement-target").selectOption({ index: 1 }))
			yield* act(page, () => page.getByRole("button", { name: "Place free road" }).click())
			tally.freeRoads++
		}
	})

const playCard = (seat, tally) =>
	Effect.gen(function* () {
		const page = seat.page
		const reveal = page.getByRole("button", { name: `Reveal seat ${seat.id} development hand` })

		if ((yield* p(() => reveal.count())) === 0) return
		yield* p(() => reveal.click())

		for (const card of ["knight", "road-building", "monopoly", "year-of-plenty"]) {
			const play = page.getByRole("button", { name: `Play ${card}`, exact: true })
			const choose = page.getByRole("button", { name: `Choose ${card}`, exact: true })

			if ((yield* p(() => play.count())) > 0 && (yield* p(() => play.isEnabled()))) {
				yield* act(page, () => play.click())
				yield* record("play", { seat: seat.id, card })
				tally.plays.push(card)

				if (card === "knight") yield* moveRobber(page, "selector")

				if (card === "road-building") yield* freeRoads(page, tally)

				return
			}

			if ((yield* p(() => choose.count())) > 0 && (yield* p(() => choose.isEnabled()))) {
				yield* p(() => choose.click())
				yield* p(() => page.locator("#development-choice").selectOption({ index: 0 }))
				yield* act(page, () => page.getByRole("button", { name: "Play selected card" }).click())
				yield* record("play", { seat: seat.id, card })
				tally.plays.push(card)

				return
			}
		}

		const hide = page.getByRole("button", { name: "Hide development hand" })

		if ((yield* p(() => hide.count())) > 0) yield* p(() => hide.click())
	})

const goalFor = (hand, supply, settlementTargets) =>
	supply.settlements > 0 && settlementTargets > 0
		? costs.settlement
		: supply.cities > 0 && supply.settlements < 5
			? costs.city
			: costs.development

const exchange = (page, hand, goal) =>
	Effect.gen(function* () {
		const options = yield* p(() =>
			page
				.locator("#maritime-pair option")
				.evaluateAll(options =>
					options
						.filter(option => option.value !== "" && !option.disabled)
						.map(option => ({
							value: option.value,
							rate: Number(option.textContent.split(" ")[1]),
						})),
				),
		)

		const missing = resources.filter(r => hand[r] < (goal[r] ?? 0))

		const choice = options.find(option => {
			const [give, receive] = option.value.split(":")

			return missing.includes(receive) && hand[give] - (goal[give] ?? 0) >= option.rate
		})

		if (!choice) return false
		yield* p(() => page.locator("#maritime-pair").selectOption(choice.value))
		yield* act(page, () => page.getByRole("button", { name: "Exchange cards" }).click())
		yield* record("exchange", { pair: choice.value, rate: choice.rate })

		return true
	})

const build = (page, kind, tally, seat) =>
	Effect.gen(function* () {
		const target =
			kind === "road"
				? {
						value: yield* p(() =>
							page
								.locator("#placement-target option")
								.nth(1 + Math.floor(Math.random() * 2))
								.getAttribute("value")
								.catch(() => null),
						),
					}
				: yield* bestOption(page)

		if (!target.value) return
		yield* p(() => page.locator("#placement-target").selectOption(target.value))
		yield* act(page, () => page.getByRole("button", { name: `Build ${kind}`, exact: true }).click())
		tally.builds[kind]++
		yield* record("build", { seat, kind, target: target.value })
	})

const actions = (seat, tally) =>
	Effect.gen(function* () {
		const page = seat.page

		for (let i = 0; i < 16; i++) {
			if (!/Build, trade or end turn/.test(yield* status(page))) return
			const hand = yield* ownHand(page)
			const supply = yield* supplyOf(page, seat.id)

			if (affords(hand, costs.city) && supply.cities > 0 && (yield* targetsFor(page, "city")) > 0) {
				yield* build(page, "city", tally, seat.id)
				continue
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
				supply.roads > 0 &&
				(yield* targetsFor(page, "road")) > 0
			) {
				yield* build(page, "road", tally, seat.id)
				continue
			}

			const buy = page.locator("#buy-development")

			if (
				affords(hand, costs.development) &&
				!affords(hand, costs.city) &&
				(yield* p(() => buy.count())) > 0 &&
				(yield* p(() => buy.isEnabled()))
			) {
				yield* act(page, () => buy.click())
				tally.purchases++
				yield* record("purchase", { seat: seat.id })
				continue
			}

			if (yield* exchange(page, hand, goalFor(hand, supply, settlementTargets))) {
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

			if ((yield* p(() => page.locator("#roll").count())) > 0) {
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

			if (/Build, trade or end turn/.test(yield* status(page))) yield* playCard(actor, tally)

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

		assert.ok(yield* won(seats), `a seat reaches ten within 400 turns: ${JSON.stringify(tally)}`)
		const announcement = yield* status(seats[0].page)
		const winner = seats.find(
			seat => seat.id === seatIn(announcement.replace(/^.*?(Seat [A-D] wins)/, "$1")),
		)
		yield* p(() => winner.page.waitForFunction(() => document.activeElement?.id === "turn-status"))

		for (const seat of seats) {
			assert.equal(yield* status(seat.page), announcement, `tab ${seat.id} shows the winner`)

			const controls = yield* p(() =>
				seat.page
					.getByRole("button", {
						name: /^(Roll dice|End turn|Build road|Build settlement|Build city|Exchange cards|Buy development card)$/,
					})
					.count(),
			)

			assert.equal(controls, 0, `tab ${seat.id} has no turn controls after the win`)
			assert.equal(yield* p(() => seat.page.locator("#placement-target").count()), 0)
			yield* p(() =>
				seat.page.screenshot({ path: `${evidence}/game-won-${seat.id}.png`, fullPage: true }),
			)
		}

		yield* assertPrivate(seats)
		yield* record("won", { announcement, ...tally })
		process.stdout.write(
			`PASS online 3-seat game to a win in ${tally.turns + 1} turns: ${announcement} ${JSON.stringify(tally)}\n`,
		)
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
			yield* journey === "game" ? gameJourney(browser) : setupJourney(browser)
			assert.deepEqual(errors, [])
		}),
	browser => p(() => browser.close()),
)

Effect.runPromise(verify).catch(error => {
	process.stderr.write(`${error.stack ?? error}\n`)
	process.exitCode = 1
})
