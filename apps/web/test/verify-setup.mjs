import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { Array, Effect } from "effect"

const require = createRequire(import.meta.url)

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")

const origin = process.env.BOARD_TEST_ORIGIN || "http://127.0.0.1:5197"

const evidence = process.env.SETUP_EVIDENCE || "/tmp/settle-setup-ui-evidence"

const verify = Effect.gen(function* () {
	const browser = yield* Effect.promise(() =>
		chromium.launch({
			executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
			headless: true,
			args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
		}),
	)

	try {
		const page = yield* Effect.promise(() =>
			browser.newPage({
				viewport: { width: 1280, height: 900 },
				hasTouch: true,
				recordVideo: { dir: evidence },
			}),
		)

		page.setDefaultTimeout(10000)

		const errors = []
		page.on("pageerror", error => errors.push(error.message))

		const status = () =>
			Effect.promise(() => page.locator("#setup-status, #turn-status").textContent())

		const focusId = () => Effect.promise(() => page.evaluate(() => document.activeElement.id))
		const press = key => Effect.promise(() => page.keyboard.press(key))

		const hands = () =>
			Effect.promise(() =>
				page.locator(".seat-summary").evaluateAll(seats => {
					const result = []

					for (const seat of seats) {
						const hand = {}

						for (const dt of seat.querySelectorAll("dt"))
							hand[dt.textContent] = Number(dt.nextElementSibling.textContent)
						result.push(hand)
					}

					return result
				}),
			)

		const expected = count =>
			Array.makeBy(count, () => ({ lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }))

		const tabTo = id =>
			Effect.gen(function* () {
				for (let i = 0; i < 15; i++) {
					const focused = yield* focusId()

					if (focused === id) return
					yield* press("Tab")
				}

				assert.fail(`Could not tab to ${id}`)
			})

		yield* Effect.promise(() => page.goto(origin))
		yield* Effect.promise(() => page.locator("settle-board canvas").waitFor())
		yield* tabTo("seat-count")
		yield* press("ArrowDown")
		yield* Effect.promise(() =>
			page.locator('.seat-summary[aria-label="Seat D (white)"]').waitFor(),
		)
		yield* tabTo("placement-target")

		for (const count of [4, 3]) {
			if (count === 3) {
				yield* Effect.promise(() => page.locator("#seat-count").selectOption("3"))
				yield* Effect.promise(() =>
					page.waitForFunction(() => document.querySelectorAll(".seat-summary").length === 3),
				)
			}

			const totals = expected(count)

			for (let step = 0; step < count * 4; step++) {
				const before = yield* status()
				const seat = before.match(/Seat ([A-D])/)[1].charCodeAt(0) - 65

				const label = yield* Effect.promise(() =>
					page.locator("#placement-target option").nth(1).textContent(),
				)

				assert.match(label, /^[VE]\d+ \([ve]:/)

				if (step >= count * 2 && step % 2 === 0) {
					const resources = {
						forest: "lumber",
						pasture: "wool",
						fields: "grain",
						hills: "brick",
						mountains: "ore",
					}

					for (const match of label.matchAll(/(forest|pasture|fields|hills|mountains) \d+/g))
						totals[seat][resources[match[1]]]++
				}

				if (count === 4) {
					const focused = yield* focusId()
					assert.equal(focused, "placement-target", `keyboard step ${step}`)
					yield* press("ArrowDown")
					yield* Effect.promise(() =>
						page.waitForFunction(
							() => document.querySelector(".placement-controls button").disabled === false,
						),
					)
					yield* press("Tab")
					const button = yield* Effect.promise(() => page.locator(":focus").textContent())
					assert.match(button, /^Place /)
					yield* press(step % 2 !== 0 ? "Space" : "Enter")
				} else {
					const id = yield* Effect.promise(() =>
						page.locator("#placement-target option").nth(1).getAttribute("value"),
					)

					yield* Effect.promise(() => page.locator("settle-board").scrollIntoViewIfNeeded())

					const vertices = Array.map([...id.matchAll(/v:(-?\d+):(-?\d+)/g)], match => ({
						x: ((Number(match[1]) * Math.sqrt(3)) / 2) * 58,
						y: Number(match[2]) * 29,
					}))

					const bounds = yield* Effect.promise(() =>
						page.locator("settle-board canvas").boundingBox(),
					)

					const scale = Math.min(bounds.width / 720, bounds.height / 660)

					const x =
						bounds.x +
						bounds.width / 2 +
						(Array.reduce(vertices, 0, (sum, v) => sum + v.x) / vertices.length) * scale

					const y =
						bounds.y +
						bounds.height / 2 +
						(Array.reduce(vertices, 0, (sum, v) => sum + v.y) / vertices.length) * scale

					if (step === 2) yield* Effect.promise(() => page.touchscreen.tap(x, y))
					else yield* Effect.promise(() => page.mouse.click(x, y))
				}

				yield* Effect.promise(() =>
					page.waitForFunction(
						before => document.querySelector("#setup-status, #turn-status").textContent !== before,
						before,
					),
				)
				yield* Effect.promise(() =>
					page.waitForFunction(
						id => document.activeElement.id === id,
						step === count * 4 - 1 ? "roll" : "placement-target",
					),
				)

				if (count === 3 && step === count * 2) {
					const vertex = label.match(/\((v:[^)]+)\)/)[1]

					yield* Effect.promise(() =>
						page
							.locator("settle-board")
							.evaluate(
								(board, attempt) =>
									board.dispatchEvent(
										new CustomEvent("placement-attempted", { detail: { kind: "setup", attempt } }),
									),
								{
									expected: { generation: 2, step },
									seat: "C",
									placement: { kind: "settlement", vertex },
								},
							),
					)
					yield* Effect.promise(() => page.getByText(/Placement rejected: stale/).waitFor())
				}

				const actual = yield* hands()
				assert.deepEqual(actual, totals, `immediate resources for ${count} seats at step ${step}`)

				if (step === count * 2)
					yield* Effect.promise(() =>
						page.screenshot({ path: `${evidence}/second-settlement-${count}.png`, fullPage: true }),
					)
			}

			const complete = yield* status()
			assert.match(complete, /Seat A. Roll the dice./)
			const controls = yield* Effect.promise(() => page.locator("#placement-target").count())
			assert.equal(controls, 0)

			const laterActions = yield* Effect.promise(() =>
				page.getByRole("button", { name: /^(Roll|Build|Trade|End turn|Place)/ }).count(),
			)

			assert.equal(laterActions, 1)
			const supplies = yield* Effect.promise(() => page.locator(".supply").allTextContents())

			for (const supply of supplies)
				assert.equal(supply, "Supply remaining: 3 settlements, 13 roads, 4 cities.")
			yield* Effect.promise(() =>
				page.screenshot({ path: `${evidence}/complete-${count}.png`, fullPage: true }),
			)
			let observedSeven = false

			for (let turns = 0; turns < 80; turns++) {
				const beforeHands = yield* hands()
				yield* Effect.promise(() =>
					page.getByRole("button", { name: "Roll dice", exact: true }).click(),
				)
				yield* Effect.promise(() =>
					page.waitForFunction(() =>
						/Build, trade or end turn|rolled seven/.test(
							document.querySelector("#turn-status").textContent,
						),
					),
				)
				const rolled = yield* status()

				if (/rolled seven/.test(rolled)) {
					observedSeven = true
					const sevenHands = yield* hands()
					assert.deepEqual(sevenHands, beforeHands, "seven has no production")

					for (;;) {
						const discardStatus = yield* status()

						if (!/must discard/.test(discardStatus)) break

						const inputs = yield* Effect.promise(() =>
							page
								.locator('input[id^="discard-"]')
								.evaluateAll(inputs =>
									inputs.map(input => ({ id: input.id, max: Number(input.max) })),
								),
						)

						let remaining = Math.floor(inputs.reduce((sum, input) => sum + input.max, 0) / 2)

						for (const input of inputs) {
							const amount = Math.min(input.max, remaining)
							remaining -= amount
							yield* Effect.promise(() => page.locator(`#${input.id}`).fill(String(amount)))
						}

						yield* Effect.promise(() =>
							page.getByRole("button", { name: "Discard cards", exact: true }).click(),
						)
						yield* Effect.promise(() =>
							page.waitForFunction(
								before => document.querySelector("#turn-status").textContent !== before,
								discardStatus,
							),
						)
					}

					yield* Effect.promise(() => page.locator("#placement-target").selectOption({ index: 1 }))
					yield* Effect.promise(() =>
						page.locator(".placement-controls button:not([disabled])").waitFor(),
					)
					const target = yield* Effect.promise(() => page.locator("#placement-target").inputValue())

					if (count === 3) {
						const [q, r] = target.slice(2).split(":").map(Number)
						yield* Effect.promise(() =>
							page.locator("settle-board canvas").scrollIntoViewIfNeeded(),
						)

						const bounds = yield* Effect.promise(() =>
							page.locator("settle-board canvas").boundingBox(),
						)

						const scale = Math.min(bounds.width / 720, bounds.height / 660)
						yield* Effect.promise(() =>
							page.mouse.click(
								bounds.x + bounds.width / 2 + (Math.sqrt(3) / 2) * 58 * (2 * q + r) * scale,
								bounds.y + bounds.height / 2 + 29 * 3 * r * scale,
							),
						)
					} else {
						yield* Effect.promise(() => page.locator("#placement-target").focus())
						yield* press("Tab")
						yield* press("Enter")
					}

					yield* Effect.promise(() =>
						page.waitForFunction(() =>
							/choose an adjacent victim|Build, trade or end turn/.test(
								document.querySelector("#turn-status").textContent,
							),
						),
					)
					const victim = page.getByRole("button", { name: /^Steal from seat/ }).first()

					const victimCount = yield* Effect.promise(() => victim.count())

					if (victimCount > 0) yield* Effect.promise(() => victim.click())
					yield* Effect.promise(() =>
						page.getByRole("button", { name: "End turn", exact: true }).waitFor(),
					)
					const rollCount = yield* Effect.promise(() => page.locator("#roll").count())
					assert.equal(rollCount, 0, "seven resolves without reroll")
					yield* Effect.promise(() =>
						page.screenshot({ path: `${evidence}/seven-${count}.png`, fullPage: true }),
					)
					yield* Effect.promise(() =>
						page.getByRole("button", { name: "End turn", exact: true }).click(),
					)
					yield* Effect.promise(() => page.locator("#roll").waitFor())
					process.stdout.write(
						`PASS public ${count}-seat seven, ${count === 3 ? "canvas" : "keyboard DOM"} move, actions and next roll\n`,
					)
					break
				}

				yield* Effect.promise(() =>
					page.getByRole("button", { name: "End turn", exact: true }).click(),
				)
			}

			assert.ok(observedSeven, "real random seven observed within 80 rolls")
		}

		for (const reset of ["restart", "count", "new-board"]) {
			process.stdout.write(`Checking ${reset}\n`)

			if (reset !== "restart")
				yield* Effect.promise(() => page.locator("#placement-target").selectOption({ index: 1 }))

			const vertex =
				reset === "restart"
					? "v:-5:-1"
					: yield* Effect.promise(() => page.locator("#placement-target").inputValue())

			const captured = {
				expected: {
					generation: reset === "restart" ? 2 : reset === "count" ? 3 : 4,
					step: reset === "restart" ? 12 : 0,
				},
				seat: "A",
				placement: { kind: "settlement", vertex },
			}

			if (reset === "restart")
				yield* Effect.promise(() =>
					page.getByRole("button", { name: "Restart setup", exact: true }).click(),
				)

			if (reset === "count")
				yield* Effect.promise(() => page.locator("#seat-count").selectOption("4"))

			if (reset === "new-board") {
				yield* Effect.promise(() =>
					page.getByRole("button", { name: "New board", exact: true }).click(),
				)
				yield* Effect.promise(() => page.getByText("Seed 2026", { exact: true }).waitFor())
			}

			yield* Effect.promise(() =>
				page.waitForFunction(() => document.querySelector("#placement-target")?.value === ""),
			)
			yield* Effect.promise(() =>
				page
					.locator("settle-board")
					.evaluate(
						(board, attempt) =>
							board.dispatchEvent(
								new CustomEvent("placement-attempted", { detail: { kind: "setup", attempt } }),
							),
						captured,
					),
			)
			yield* Effect.promise(() => page.getByText(/Placement rejected: stale/).waitFor())
			const pieces = yield* Effect.promise(() => page.locator(".owned-pieces").allTextContents())
			assert.ok(Array.every(pieces, text => text === "Settlements: none. Roads: none."))
			const actual = yield* hands()
			assert.deepEqual(actual, expected(reset === "restart" ? 3 : 4))

			const seed = yield* Effect.promise(() =>
				page.getByText(reset === "new-board" ? "Seed 2026" : "Seed 2025", { exact: true }).count(),
			)

			assert.equal(seed, 1)
		}

		process.stdout.write("Checking DOM replay\n")
		yield* Effect.promise(() =>
			page.getByRole("button", { name: "Restart setup", exact: true }).click(),
		)
		yield* Effect.promise(() =>
			page.waitForFunction(
				() =>
					/Placement rejected/.test(
						document.querySelector("#setup-status, #turn-status").textContent,
					) === false,
			),
		)
		yield* Effect.promise(() => page.locator("#placement-target").selectOption({ index: 1 }))
		yield* Effect.promise(() =>
			page.waitForFunction(
				() => document.querySelector(".placement-controls button").disabled === false,
			),
		)
		yield* Effect.promise(() =>
			page.locator(".placement-controls button").evaluate(button => {
				button.click()
				button.click()
			}),
		)
		yield* Effect.promise(() => page.getByText(/Placement rejected: stale/).waitFor())
		const supplies = yield* Effect.promise(() => page.locator(".supply").allTextContents())
		assert.equal(supplies[0], "Supply remaining: 4 settlements, 15 roads, 4 cities.")
		yield* Effect.promise(() => page.setViewportSize({ width: 360, height: 740 }))
		yield* Effect.promise(() => page.locator("#placement-target").scrollIntoViewIfNeeded())

		const fits = yield* Effect.promise(() =>
			page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
		)

		assert.equal(fits, true)
		const bounds = yield* Effect.promise(() => page.locator("#placement-target").boundingBox())
		assert.ok(bounds.width > 250 && bounds.x >= 0 && bounds.x + bounds.width <= 360)
		yield* Effect.promise(() => page.screenshot({ path: `${evidence}/mobile.png`, fullPage: true }))
		yield* Effect.promise(() =>
			page.locator("settle-board").evaluate(board =>
				board.dispatchEvent(
					new CustomEvent("render-failed", {
						detail: { message: "The board could not be rendered. Try reloading the page." },
					}),
				),
			),
		)

		for (const reset of ["restart", "count", "new-board"]) {
			if (reset === "restart")
				yield* Effect.promise(() =>
					page.getByRole("button", { name: "Restart setup", exact: true }).click(),
				)

			if (reset === "count")
				yield* Effect.promise(() => page.locator("#seat-count").selectOption("3"))

			if (reset === "new-board") {
				yield* Effect.promise(() =>
					page.getByRole("button", { name: "New board", exact: true }).click(),
				)
				yield* Effect.promise(() => page.getByText("Seed 2027", { exact: true }).waitFor())
			}

			const error = yield* Effect.promise(() => page.getByRole("alert").textContent())
			assert.equal(error, "The board could not be rendered. Try reloading the page.")
		}

		assert.deepEqual(errors, [])
		yield* Effect.promise(() => page.close())
		process.stdout.write(
			"PASS public app: four seats keyboard-only with focus, three seats mouse/touch, exact immediate grants and final supplies, reset/count/stale input/new-board, 360px layout, setup handoff offers Roll dice\n",
		)
	} finally {
		yield* Effect.promise(() => browser.close())
	}
})

Effect.runPromise(verify).catch(error => {
	process.stderr.write(`${error.stack}\n`)
	process.exitCode = 1
})
