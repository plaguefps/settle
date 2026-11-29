/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date, effecttsgo/global-json,
   effecttsgo/new-promise, effecttsgo/prefer-effect-array,
   effecttsgo/strict-boolean-expressions --
   The MCP bridge imports this, perhaps before dependencies are installed, so it uses Node alone. */
// The DevTools servers of this checkout's dev servers. Each takes a free port, so that checkouts
// never share one, and records it here for `mcp.mjs` to find.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

// Tests set their own directory.
const directory =
	process.env.SETTLE_DEVTOOLS_RECORDS ||
	fileURLToPath(new URL("../../.vite/devtools", import.meta.url))

const file = pid => join(directory, `${pid}.json`)

const running = pid => {
	try {
		// Signal 0 only checks that the process exists.
		return process.kill(pid, 0)
	} catch {
		return false
	}
}

const read = path => {
	try {
		return [JSON.parse(readFileSync(path, "utf8"))]
	} catch {
		// A record being written or removed.
		return []
	}
}

const recorded = () => {
	try {
		return readdirSync(directory).flatMap(name => read(join(directory, name)))
	} catch {
		// No dev server has run in this checkout.
		return []
	}
}

/** The newest server whose process still runs. */
export const newestServer = () =>
	recorded()
		.filter(server => running(server.pid))
		.sort((a, b) => b.startedAt - a.startedAt)
		.at(0)

/** Records this process's server, and removes the records of dead processes. */
export const recordServer = port => {
	mkdirSync(directory, { recursive: true })

	for (const { pid } of recorded()) {
		if (!running(pid)) rmSync(file(pid), { force: true })
	}

	writeFileSync(
		file(process.pid),
		JSON.stringify({ pid: process.pid, port, startedAt: Date.now() }),
	)
}

/** A loopback port that nothing holds. */
export const freePort = () =>
	new Promise((resolve, reject) => {
		const probe = createServer()

		probe.once("error", reject)
		probe.listen(0, "127.0.0.1", () => {
			const { port } = probe.address()

			probe.close(() => resolve(port))
		})
	})
