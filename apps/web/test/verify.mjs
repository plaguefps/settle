import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { Effect } from "effect"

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
				browser.newPage({ viewport: { width: 1000, height: 900 } }),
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
			yield* Effect.promise(() => page.goto(origin))
			yield* Effect.promise(() => page.locator("settle-board canvas").waitFor())
			yield* Effect.promise(() => page.getByRole("checkbox", { name: "Show topology" }).click())
			yield* Effect.promise(() => page.getByRole("button", { name: "New board" }).click())
			yield* Effect.promise(() => page.getByText("Seed 2026", { exact: true }).waitFor())
			const canvases = yield* Effect.promise(() => page.locator("settle-board canvas").count())
			assert.equal(canvases, 1)
			assert.deepEqual(errors, [])
			process.stdout.write(
				"PASS 12 building textures, adapter browser proof and preview controls\n",
			)
		}),
	browser => Effect.promise(() => browser.close()),
)

Effect.runPromise(verify).catch(error => {
	process.stderr.write(`${error}\n`)
	process.exitCode = 1
})
