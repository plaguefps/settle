/* oxlint-disable effecttsgo/node-builtin-import, effecttsgo/async-function, effecttsgo/global-fetch,
   effecttsgo/global-json, effecttsgo/global-timers, effecttsgo/new-error,
   effecttsgo/prefer-effect-array, effecttsgo/prefer-effect-string,
   effecttsgo/strict-boolean-expressions, anti-slop-effect/no-nullish-absence --
   An agent starts this, perhaps before dependencies are installed, so it uses Node alone. */
// The MCP server `.mcp.json` gives to agents. It passes requests from stdio to the DevTools server
// of this checkout's newest dev server. It connects while none runs, and announces the tools when
// one starts.
import { createInterface } from "node:readline"
import { newestServer } from "./servers.mjs"

const notRunning = "This checkout has no dev server running. Start one with vpr dev or vpr dev:web."

const latestProtocol = "2025-06-18"

let initializeParams

// The server's own MCP session: { pid, port, session }.
let connection

let opening

const send = message => process.stdout.write(`${JSON.stringify(message)}\n`)

const post = async (port, session, message) => {
	const headers = new Headers({
		"content-type": "application/json",
		accept: "application/json, text/event-stream",
	})

	if (session) headers.set("mcp-session-id", session)

	const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
		method: "POST",
		headers,
		body: JSON.stringify(message),
	})

	const body = await response.text()

	if (!response.ok) throw new Error(`The DevTools server answered ${response.status}.`)

	const texts = response.headers.get("content-type")?.includes("text/event-stream")
		? body
				.split("\n")
				.filter(line => line.startsWith("data:"))
				.map(line => line.slice("data:".length))
		: [body].filter(text => text !== "")

	return {
		session: response.headers.get("mcp-session-id") ?? session,
		reply: texts.flatMap(text => JSON.parse(text)).find(({ id }) => id === message.id),
	}
}

const open = async ({ pid, port }) => {
	const { session } = await post(port, undefined, {
		jsonrpc: "2.0",
		id: "bridge",
		method: "initialize",
		params: initializeParams,
	})

	await post(port, session, { jsonrpc: "2.0", method: "notifications/initialized" })

	return { pid, port, session }
}

/** The connection to the newest running server. Opens one when that server has changed. */
const connect = async () => {
	// The request that began opening and the poll share one connection.
	if (opening) return opening

	const server = newestServer()

	if (connection && connection.pid === server?.pid && connection.port === server.port)
		return connection

	connection = undefined

	if (!server) throw new Error(notRunning)

	opening = open(server)

	try {
		connection = await opening

		return connection
	} finally {
		opening = undefined
	}
}

/** Sends a request once. One that failed may have run, so only the agent may repeat it. */
const forward = async message => {
	const { port, session } = await connect()

	try {
		return (await post(port, session, message)).reply
	} catch (error) {
		connection = undefined

		throw error
	}
}

const answer = async message => {
	const { id, method, params } = message
	const reply = { jsonrpc: "2.0", id }

	if (method === "initialize") {
		initializeParams = params

		return {
			...reply,
			result: {
				protocolVersion: params.protocolVersion ?? latestProtocol,
				capabilities: { tools: { listChanged: true } },
				serverInfo: { name: "settle-devtools", version: "1.0.0" },
				instructions:
					"Effect UI DevTools of this checkout's newest dev server. The tools appear once vpr dev or vpr dev:web runs.",
			},
		}
	}

	if (method === "ping") return { ...reply, result: {} }

	try {
		const answered = await forward(message)

		if (!answered) throw new Error("The DevTools server sent no reply.")

		return answered
	} catch (error) {
		return method === "tools/list"
			? { ...reply, result: { tools: [] } }
			: { ...reply, error: { code: -32000, message: error.message } }
	}
}

createInterface({ input: process.stdin })
	.on("line", async line => {
		const message = JSON.parse(line)

		// The client's notifications concern its session with this bridge.
		if (message.id === undefined) return

		send(await answer(message))
	})
	.on("close", () => process.exit())

let announced

// A server that starts, stops or is replaced changes the tools.
setInterval(async () => {
	if (!initializeParams) return

	const port = await connect().then(
		connected => connected.port,
		() => undefined,
	)

	if (port !== announced) send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })
	announced = port
}, 1_000)
