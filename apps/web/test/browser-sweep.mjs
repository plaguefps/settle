/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/new-promise, effecttsgo/async-function,
   effecttsgo/global-console, effecttsgo/global-date, effecttsgo/prefer-effect-array,
   effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-number --
   It only starts and stops processes, so it uses Node alone. Importing the Effect platform for Node
   here would also bring Node's types into every other script. */
import { execFileSync, spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, openSync, readFileSync } from "node:fs"
import { availableParallelism, tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"

/**
 * Plays the room journeys in real browsers, on a stack of its own:
 *
 *   node apps/web/test/browser-sweep.mjs [browser or journey…]
 *
 * With no browser named it runs all three, and with no journey named it runs
 * `parity` and `setup`. `game` can still be passed explicitly for manual
 * full-game runs; the others in verify-rooms.mjs need a faster room clock.
 */
const browsers = ["chromium", "firefox", "webkit"]

// The longest first, so that it does not run alone at the end.
const defaultJourneys = ["parity", "setup"]

const journeys = [...defaultJourneys, "game"]

const root = fileURLToPath(new URL("../../../", import.meta.url))

const script = fileURLToPath(new URL("verify-rooms.mjs", import.meta.url))

const names = process.argv.slice(2)

const unknown = names.filter(name => ![...browsers, ...journeys].includes(name))

if (unknown.length > 0) {
	console.error(`No browser or journey ${unknown.join(", ")}.`)
	console.error(`Browsers: ${browsers.join(", ")}. Journeys: ${journeys.join(", ")}.`)
	process.exit(2)
}

/** The ones asked for, or the default set. */
const chosen = (all, fallback = all) => {
	const asked = all.filter(name => names.includes(name))

	return asked.length > 0 ? asked : fallback
}

const evidence = process.env.ROOM_EVIDENCE || mkdtempSync(join(tmpdir(), "settle-browsers-"))

mkdirSync(evidence, { recursive: true })

/** Every process below this one, the deepest first. */
const descendants = () => {
	const all = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" })
		.trim()
		.split("\n")
		.map(line => line.trim().split(/\s+/).map(Number))

	const below = parent =>
		all.filter(([, of]) => of === parent).flatMap(([pid]) => [...below(pid), pid])

	return below(process.pid)
}

// The sidecar that holds the stack's ports has a session of its own, so each process is stopped by id.
process.on("exit", () => {
	for (const pid of descendants()) {
		try {
			process.kill(pid, "SIGTERM")
		} catch {
			// It had already ended.
		}
	}
})

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(130))

/** Runs a command with its output in `logFile`. */
const start = ({ command, args, env, logFile }) => {
	const log = openSync(logFile, "w")

	return spawn(command, args, {
		cwd: root,
		env: { ...process.env, ...env },
		stdio: ["ignore", log, log],
	})
}

const ended = child =>
	new Promise((resolve, reject) => {
		child.on("error", reject)
		child.on("exit", resolve)
	})

const stackLog = join(evidence, "stack.log")

// The clocks run ten times slower, so that none runs out on a slow step.
const stack = start({
	command: "vpr",
	args: ["dev"],
	env: { SETTLE_CLOCK_SCALE: "10" },
	logFile: stackLog,
})

let stackEnded = false

ended(stack).then(
	() => (stackEnded = true),
	() => (stackEnded = true),
)

/** The url that the stack prints when it is up. */
const started = async () => {
	const deadline = Date.now() + 120_000

	while (!stackEnded && Date.now() < deadline) {
		const found = [...readFileSync(stackLog, "utf8").matchAll(/url: '([^']+)'/g)]

		if (found.length > 0) return found[0][1]
		await sleep(200)
	}

	console.error(`The stack did not start:\n${readFileSync(stackLog, "utf8")}`)
	process.exit(1)
}

const origin = await started()

console.log(`Stack at ${origin}. Logs and screenshots in ${evidence}`)

/** Plays one journey in one browser, and says whether it passed. */
const play = async ({ browser, journey }) => {
	const directory = join(evidence, `${browser}-${journey}`)
	const logFile = join(directory, "journey.log")
	const from = Date.now()

	mkdirSync(directory, { recursive: true })

	const code = await ended(
		start({
			command: process.execPath,
			args: [script],
			env: {
				BOARD_TEST_ORIGIN: origin,
				ROOM_BROWSER: browser,
				ROOM_JOURNEY: journey,
				ROOM_EVIDENCE: directory,
			},
			logFile,
		}),
	)

	const passed = code === 0

	console.log(
		`${passed ? "PASS" : "FAIL"} ${browser} ${journey} (${Math.round((Date.now() - from) / 1000)} s)`,
	)

	if (!passed) {
		// Each step is one line of JSON, and the reason is what else it printed.
		const lines = readFileSync(logFile, "utf8").split("\n")

		console.error(lines.filter(line => line[0] !== "{").join("\n"))
	}

	return passed
}

const queue = chosen(journeys, defaultJourneys).flatMap(journey =>
	chosen(browsers).map(browser => ({ browser, journey })),
)

const total = queue.length

const results = []

const worker = async () => {
	while (queue.length > 0) results.push(await play(queue.shift()))
}

// A journey keeps up to four pages open.
const workers = Math.min(4, Math.max(1, Math.floor(availableParallelism() / 2)))

await Promise.all(Array.from({ length: workers }, worker))

const passed = results.filter(result => result).length

console.log(`${passed} of ${total} passed`)

process.exit(passed === total ? 0 : 1)
