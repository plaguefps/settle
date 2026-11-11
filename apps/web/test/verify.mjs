import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { Effect, Schema } from "effect"

const require = createRequire(import.meta.url)

const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")

const origin = process.env.BOARD_TEST_ORIGIN || "http://127.0.0.1:5183"

const verify = Effect.acquireUseRelease(
	Effect.promise(() =>
		chromium.launch({
			headless: true,
			executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
			args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
		}),
	),
	browser =>
		Effect.gen(function* () {
			const page = yield* Effect.promise(() =>
				browser.newPage({
					viewport: { width: 1000, height: 900 },
					deviceScaleFactor: 2,
					hasTouch: true,
					recordVideo: { dir: "/tmp/settle-board-input-evidence" },
				}),
			)

			const errors = []
			page.on("pageerror", error => errors.push(error.message))
			yield* Effect.promise(() =>
				page.exposeFunction("reportBoardWindowError", message => {
					errors.push(message)
				}),
			)
			yield* Effect.promise(() =>
				page.addInitScript(() => {
					window.addEventListener("error", event => {
						window.reportBoardWindowError(event.message)
					})
				}),
			)
			yield* Effect.promise(() => page.goto(`${origin}/test/pieces.html`))
			yield* Effect.promise(() =>
				page.waitForFunction(() => document.querySelector("#result").textContent !== "running"),
			)
			const piecesResult = yield* Effect.promise(() => page.locator("#result").textContent())
			const piecesCount = yield* Effect.promise(() => page.locator("canvas").count())
			assert.equal(piecesResult, "passed")
			assert.equal(piecesCount, 12)
			assert.deepEqual(errors, [])
			yield* Effect.promise(() => page.goto(`${origin}/test/board.html`))
			yield* Effect.promise(() =>
				page.waitForFunction(
					() => document.querySelector("#result").textContent !== "running",
					{},
					{ timeout: 30000 },
				),
			)
			const result = yield* Effect.promise(() => page.locator("#result").textContent())
			assert.equal(result, "passed")
			assert.deepEqual(errors, [])
			yield* Effect.promise(() => page.locator("#input-board canvas").waitFor())

			const state = () =>
				Effect.promise(() => page.locator("#input-state").textContent()).pipe(
					Effect.map(Schema.decodeSync(Schema.fromJsonString(Schema.Unknown))),
				)

			const initialTarget = (yield* state()).targets[0]

			const position = () =>
				Effect.gen(function* () {
					const current = yield* state()
					const target = current.targets[0]

					const bounds = yield* Effect.promise(() =>
						page.locator("#input-board canvas").boundingBox(),
					)

					const scale = Math.min(bounds.width / 720, bounds.height / 660)

					return {
						x: bounds.x + bounds.width / 2 + target.x * scale,
						y: bounds.y + bounds.height / 2 + target.y * scale,
					}
				})

			const settle = () => Effect.sleep("120 millis")

			const clickTarget = () =>
				Effect.gen(function* () {
					yield* Effect.promise(() => page.locator("#input-board").scrollIntoViewIfNeeded())
					yield* settle()
					const p = yield* position()
					yield* Effect.promise(() => page.mouse.click(p.x, p.y))
					yield* settle()
				})

			for (const seats of [3, 4]) {
				yield* Effect.promise(() =>
					page.getByRole("button", { name: `Reset ${seats}`, exact: true }).click(),
				)

				for (let step = 0; step < 4 * seats; step++) {
					if (step < 2) {
						yield* Effect.promise(() => page.locator("#input-board").scrollIntoViewIfNeeded())
						yield* settle()

						for (const button of ["right", "middle"]) {
							const before = yield* state()
							const p = yield* position()
							yield* Effect.promise(() => page.mouse.click(p.x, p.y, { button }))
							yield* settle()
							const after = yield* state()
							assert.equal(after.step, before.step, `${button} click does not place a piece`)
							assert.equal(after.delivered, before.delivered, `${button} click does not dispatch`)
						}
					}

					if (step === 4) {
						yield* Effect.promise(() =>
							page.getByRole("button", { name: "Resize board", exact: true }).click(),
						)
						yield* settle()
					}

					if (step === 1) {
						const before = (yield* state()).delivered

						const bounds = yield* Effect.promise(() =>
							page.locator("#input-board canvas").boundingBox(),
						)

						yield* Effect.promise(() =>
							page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2),
						)
						yield* settle()
						assert.equal((yield* state()).delivered, before, "nonlegal center does not dispatch")
					}

					if (step === 2) {
						const p = yield* position()
						yield* Effect.promise(() => page.touchscreen.tap(p.x, p.y))
						yield* settle()
					} else yield* clickTarget()
					assert.equal((yield* state()).step, step + 1, `native ${seats}-seat step ${step}`)
				}

				assert.equal((yield* state()).settlements, seats * 2)
				assert.equal((yield* state()).roads, seats * 2)
				yield* Effect.promise(() =>
					page.screenshot({ path: `/tmp/settle-board-input-evidence/complete-${seats}.png` }),
				)
			}

			yield* Effect.promise(() =>
				page.getByRole("button", { name: "Reset 4", exact: true }).click(),
			)
			yield* Effect.promise(() => page.locator("#input-board").scrollIntoViewIfNeeded())
			yield* settle()
			let p = yield* position()
			yield* Effect.promise(() => page.mouse.move(p.x, p.y))
			yield* Effect.promise(() => page.mouse.down())
			yield* Effect.promise(() =>
				page
					.getByRole("button", { name: "Coalesced reset", exact: true })
					.evaluate(button => button.click()),
			)
			yield* settle()
			yield* Effect.promise(() => page.mouse.up())
			yield* settle()
			assert.equal((yield* state()).step, 0, "reset midgesture cannot place with a new token")
			yield* clickTarget()
			assert.equal((yield* state()).step, 1)
			const delivered = (yield* state()).delivered
			p = yield* position()
			yield* Effect.promise(() => page.mouse.move(p.x, p.y))
			yield* Effect.promise(() => page.mouse.down())
			yield* Effect.promise(() =>
				page
					.getByRole("button", { name: "Disconnect board", exact: true })
					.evaluate(button => button.click()),
			)
			yield* Effect.promise(() => page.mouse.up())
			yield* settle()
			assert.equal((yield* state()).delivered, delivered, "no disconnected attempt")
			yield* Effect.promise(() =>
				page.getByRole("button", { name: "Reconnect board", exact: true }).click(),
			)
			yield* Effect.promise(() => page.locator("#input-board canvas").waitFor())
			yield* clickTarget()
			assert.equal((yield* state()).step, 2)
			yield* Effect.promise(() =>
				page.screenshot({ path: "/tmp/settle-board-input-evidence/reconnected.png" }),
			)

			yield* Effect.promise(() => page.locator("#normal-board canvas").waitFor())

			const normalState = () =>
				Effect.promise(() => page.locator("#normal-state").textContent()).pipe(
					Effect.map(Schema.decodeSync(Schema.fromJsonString(Schema.Unknown))),
				)

			const fixture = yield* normalState()
			assert.equal(fixture.fixture, true)
			const city = fixture.targets[0].attempt.target.vertex
			yield* Effect.promise(() => page.locator("#normal-board").scrollIntoViewIfNeeded())

			const normalBounds = yield* Effect.promise(() =>
				page.locator("#normal-board canvas").boundingBox(),
			)

			const coordinates = city.split(":").slice(1).map(Number)
			const normalScale = Math.min(normalBounds.width / 720, normalBounds.height / 660)
			yield* Effect.promise(() =>
				page.mouse.click(
					normalBounds.x +
						normalBounds.width / 2 +
						((coordinates[0] * Math.sqrt(3)) / 2) * 58 * normalScale,
					normalBounds.y + normalBounds.height / 2 + coordinates[1] * 29 * normalScale,
				),
			)
			yield* Effect.promise(() =>
				page.waitForFunction(() => document.querySelector("#normal-state").dataset.cities === "1"),
			)

			const purchased = yield* normalState()
			assert.equal(purchased.game.seats[0].hand.ore, 2)
			assert.equal(purchased.view.seats[0].supply.settlements, 4)
			yield* Effect.promise(() =>
				page.screenshot({ path: "/tmp/settle-board-input-evidence/fixture-city.png" }),
			)
			yield* Effect.promise(() =>
				page.getByRole("button", { name: "Fixture move robber", exact: true }).click(),
			)
			yield* settle()

			const robberFixture = yield* Effect.promise(() =>
				page.locator("#normal-state").textContent(),
			).pipe(Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))))

			const move = robberFixture.targets[0]
			assert.equal(move.kind, "robber")
			const hex = robberFixture.game.board.hexes.find(hex => hex.id === move.attempt.target.hex)
			yield* Effect.promise(() => page.locator("#normal-board").scrollIntoViewIfNeeded())

			const hexBounds = yield* Effect.promise(() =>
				page.locator("#normal-board canvas").boundingBox(),
			)

			const hexScale = Math.min(hexBounds.width / 720, hexBounds.height / 660)
			yield* Effect.promise(() =>
				page.mouse.click(
					hexBounds.x +
						hexBounds.width / 2 +
						(Math.sqrt(3) / 2) * 58 * (2 * hex.axial.q + hex.axial.r) * hexScale,
					hexBounds.y + hexBounds.height / 2 + 29 * 3 * hex.axial.r * hexScale,
				),
			)
			yield* settle()

			const movedFixture = yield* Effect.promise(() =>
				page.locator("#normal-state").textContent(),
			).pipe(Effect.flatMap(Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))))

			assert.equal(movedFixture.game.robber, hex.id, "native hex fixture moves live robber")
			assert.deepEqual(
				movedFixture.game.board,
				robberFixture.game.board,
				"native hex fixture keeps generated board",
			)

			yield* Effect.promise(() => page.goto(origin))
			yield* Effect.promise(() => page.locator("settle-board canvas").waitFor())
			yield* Effect.promise(() => page.locator("settle-board canvas").scrollIntoViewIfNeeded())
			yield* settle()

			const productionBounds = yield* Effect.promise(() =>
				page.locator("settle-board canvas").boundingBox(),
			)

			const productionScale = Math.min(productionBounds.width / 720, productionBounds.height / 660)
			yield* Effect.promise(() =>
				page.mouse.click(
					productionBounds.x + productionBounds.width / 2 + initialTarget.x * productionScale,
					productionBounds.y + productionBounds.height / 2 + initialTarget.y * productionScale,
				),
			)
			yield* Effect.promise(() =>
				page
					.getByText("Seat A (red), round 1 of 2. Place a road touching your new settlement.", {
						exact: true,
					})
					.waitFor(),
			)
			yield* Effect.promise(() => page.getByRole("checkbox", { name: "Show topology" }).click())
			yield* Effect.promise(() => page.getByRole("button", { name: "New board" }).click())
			yield* Effect.promise(() => page.getByText("Seed 2026", { exact: true }).waitFor())
			const canvases = yield* Effect.promise(() => page.locator("settle-board canvas").count())
			assert.equal(canvases, 1)
			assert.deepEqual(errors, [])
			process.stdout.write(
				"PASS 12 acquired Pixi building textures, scope/failure cleanup, adapter lifecycle, validated-fixture native city purchase, native 3/4 setup, reset gestures, resize, reconnect and preview controls\n",
			)
		}),
	browser => Effect.promise(() => browser.close()),
)

Effect.runPromise(verify).catch(error => {
	process.stderr.write(`${error}\n`)
	process.exitCode = 1
})
