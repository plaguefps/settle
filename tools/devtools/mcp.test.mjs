/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/async-function, effecttsgo/global-json,
   effecttsgo/new-promise, effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string,
   anti-slop-effect/no-nullish-absence --
   The bridge is a plain Node program, and this drives it as an agent does. */
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const bridge = fileURLToPath(new URL("mcp.mjs", import.meta.url))

/** A DevTools server whose only tool answers with the server's name. */
const devTools = async (t, name) => {
	const calls = []

	const server = createServer(async (request, response) => {
		const chunks = []

		for await (const chunk of request) chunks.push(chunk)

		const { id, method } = JSON.parse(Buffer.concat(chunks))

		const results = {
			initialize: { protocolVersion: "2025-06-18", capabilities: { tools: {} } },
			"tools/list": { tools: [{ name: "which", inputSchema: { type: "object" } }] },
			"tools/call": { content: [{ type: "text", text: name }] },
		}

		calls.push(method)

		if (method === "initialize") response.setHeader("mcp-session-id", name)
		else assert.equal(request.headers["mcp-session-id"], name)

		if (method === "lost") return request.socket.destroy()

		response.setHeader("content-type", "application/json")
		response.end(
			id === undefined ? "" : JSON.stringify({ jsonrpc: "2.0", id, result: results[method] }),
		)
	})

	await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))

	const close = () => {
		server.closeAllConnections()
		server.close()
	}

	t.after(close)

	return { port: server.address().port, calls, close }
}

const start = t => {
	const records = mkdtempSync(join(tmpdir(), "settle-devtools-"))

	const child = spawn(process.execPath, [bridge], {
		env: { ...process.env, SETTLE_DEVTOOLS_RECORDS: records },
		stdio: ["pipe", "pipe", "inherit"],
	})

	const replies = new Map()

	let changed = () => {}

	let id = 0

	createInterface({ input: child.stdout }).on("line", line => {
		const message = JSON.parse(line)

		if (message.method === "notifications/tools/list_changed") changed()
		else replies.get(message.id)(message)
	})

	t.after(() => {
		child.kill()
		rmSync(records, { recursive: true })
	})

	return {
		request: (method, params = {}) =>
			new Promise(resolve => {
				replies.set(++id, resolve)
				child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`)
			}),
		toolsChanged: () => new Promise(resolve => (changed = resolve)),
		record: (name, server) => writeFileSync(join(records, `${name}.json`), JSON.stringify(server)),
		remove: name => rmSync(join(records, `${name}.json`)),
	}
}

const initialize = agent => agent.request("initialize", { protocolVersion: "2025-06-18" })

const which = async agent => {
	const { result } = await agent.request("tools/call", { name: "which" })

	return result.content[0].text
}

const toolNames = async agent => {
	const { result } = await agent.request("tools/list")

	return result.tools.map(tool => tool.name)
}

test("connects before any dev server, then announces the tools", { timeout: 20_000 }, async t => {
	const agent = start(t)
	const server = await devTools(t, "one")

	assert.equal((await initialize(agent)).result.capabilities.tools.listChanged, true)
	assert.deepEqual(await toolNames(agent), [])
	assert.match((await agent.request("tools/call")).error.message, /no dev server running/)

	const started = agent.toolsChanged()

	agent.record("one", { pid: process.pid, port: server.port, startedAt: 1 })
	await started
	assert.deepEqual(await toolNames(agent), ["which"])
	assert.equal(await which(agent), "one")

	const stopped = agent.toolsChanged()

	agent.remove("one")
	await stopped
	assert.deepEqual(await toolNames(agent), [])
})

test("uses the newest running server", { timeout: 20_000 }, async t => {
	const agent = start(t)
	const one = await devTools(t, "one")
	const two = await devTools(t, "two")
	const dead = await devTools(t, "dead")
	const { pid } = spawnSync(process.execPath, ["--version"])

	agent.record("one", { pid: process.pid, port: one.port, startedAt: 1 })
	agent.record("dead", { pid, port: dead.port, startedAt: 3 })
	await initialize(agent)
	assert.equal(await which(agent), "one")
	agent.record("two", { pid: process.pid, port: two.port, startedAt: 2 })
	assert.equal(await which(agent), "two")
	agent.remove("two")
	assert.equal(await which(agent), "one")
	assert.deepEqual(dead.calls, [])
})

test("never repeats a request whose reply is lost", { timeout: 20_000 }, async t => {
	const agent = start(t)
	const server = await devTools(t, "one")

	agent.record("one", { pid: process.pid, port: server.port, startedAt: 1 })
	await initialize(agent)
	assert.equal((await agent.request("lost")).error.code, -32000)
	assert.equal(server.calls.filter(method => method === "lost").length, 1)
	assert.equal(await which(agent), "one")
})

test("connects once when requests arrive together", { timeout: 20_000 }, async t => {
	const agent = start(t)
	const server = await devTools(t, "one")

	agent.record("one", { pid: process.pid, port: server.port, startedAt: 1 })
	await initialize(agent)
	assert.deepEqual(await Promise.all([which(agent), which(agent)]), ["one", "one"])
	assert.equal(server.calls.filter(method => method === "initialize").length, 1)
})
