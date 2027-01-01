#!/usr/bin/env node
// The probe is a plain Node driver for live lanes, outside the product build. It uses raw
// sockets, HTTP, timers, and console output so refusals, close codes, and timing stay
// observable, and it reads untyped JSON frames. Only the rules that style conflicts with:
/* oxlint-disable effecttsgo/strict-boolean-expressions, effecttsgo/prefer-effect-array,
   effecttsgo/async-function, anti-slop-effect/no-nullish-absence, effecttsgo/global-json,
   effecttsgo/global-console, effecttsgo/prefer-effect-string, effecttsgo/prefer-effect-record,
   effecttsgo/node-builtin-import, effecttsgo/new-promise, effecttsgo/global-timers,
   effecttsgo/global-fetch, anti-slop/no-runtime-typeof, effecttsgo/global-date,
   effecttsgo/prefer-effect-number */
// Drives real sockets against a running `alchemy dev` stack and writes one JSON
// transcript per lane. Usage:
//
//   node apps/server/test/probe.mjs <lane> --origin <url vpr dev printed> [--out file.json]
//                                          [--idle 40] [--runs 6] [--submits 30]
//
// Lanes: smoke, claim, auth, origin, turns, forged-seat, duplicate, hibernate,
// reconnect, malformed, bench, all. `all` runs every lane except bench into --dir.
// Exit status is 0 only when every check in the lane passed.
import { createHash, randomBytes } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { request as httpRequest } from "node:http"
import { dirname, join } from "node:path"
import { parseArgs } from "node:util"

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		origin: { type: "string" },
		out: { type: "string" },
		dir: { type: "string", default: "." },
		idle: { type: "string", default: "40" },
		runs: { type: "string", default: "6" },
		submits: { type: "string", default: "30" },
		timeout: { type: "string", default: "5000" },
	},
})

if (values.origin === undefined) throw new Error("Set --origin to the url that vpr dev printed.")

const origin = values.origin.replace(/\/$/, "")

const idleSeconds = Number(values.idle)

const frameTimeout = Number(values.timeout)

const resources = ["brick", "lumber", "wool", "grain", "ore"]

const seats = ["A", "B", "C", "D"]

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

const sha256 = text => createHash("sha256").update(text).digest("hex")

const now = () => new Date().toISOString()

const someValue = option => (option && option._tag === "Some" ? option.value : undefined)

// Transcript ------------------------------------------------------------------

const transcript = lane => ({
	lane,
	origin,
	startedAt: now(),
	steps: [],
	sockets: {},
	checks: [],
	pass: false,
	note: "Each `board` is elided to its SHA-256; it is public and identical in every frame.",
})

const record = (log, step) => {
	log.steps.push({ at: now(), ...step })
}

const check = (log, name, pass, detail = {}) => {
	log.checks.push({ name, pass: Boolean(pass), ...detail })
	console.log(`${pass ? "PASS" : "FAIL"} ${log.lane}: ${name}`)
}

const finish = (log, path) => {
	log.finishedAt = now()
	log.pass = log.checks.length > 0 && log.checks.every(entry => entry.pass)
	mkdirSync(dirname(path), { recursive: true })
	writeFileSync(path, `${JSON.stringify(log, null, 2)}\n`)
	console.log(`${log.pass ? "PASS" : "FAIL"} ${log.lane} -> ${path}`)

	return log.pass
}

const elideBoard = frame => {
	if (frame.kind !== "snapshot") return frame
	const { board, ...stage } = frame.stage

	return { ...frame, stage: { ...stage, board: `sha256:${sha256(JSON.stringify(board))}` } }
}

// HTTP ------------------------------------------------------------------------

const cookieOf = response => (response.headers.get("set-cookie") ?? "").split(";")[0]

const createRoom = async log => {
	const response = await fetch(`${origin}/api/rooms`, {
		method: "POST",
		headers: { Origin: origin },
	})

	const body = await response.json()
	const setCookie = response.headers.get("set-cookie")
	record(log, { http: "create", status: response.status, body, setCookie: redactCookie(setCookie) })

	return {
		status: response.status,
		code: body.code,
		seat: body.seat,
		cookie: cookieOf(response),
		setCookie,
	}
}

const claimSeat = async (log, code, seat, headers = { Origin: origin }) => {
	const response = await fetch(`${origin}/api/rooms/${code}/seats`, {
		method: "POST",
		headers: { ...headers, "content-type": "application/json" },
		body: JSON.stringify({ seat }),
	})

	const body = await response.json()
	const setCookie = response.headers.get("set-cookie")
	record(log, {
		http: "claim",
		seat,
		status: response.status,
		body,
		setCookie: redactCookie(setCookie),
	})

	return { status: response.status, body, seat: body.seat, cookie: cookieOf(response), setCookie }
}

// Cookie values are bearer secrets; transcripts keep their attributes and a hash.
const redactCookie = header =>
	header
		? header.replace(
				/^([^=]+)=([^;]*)/,
				(_, name, value) => `${name}=<sha256:${sha256(value).slice(0, 16)}>`,
			)
		: null

/** Sends a raw upgrade request and reports the HTTP status, so refusals are observable. */
const rawUpgrade = (code, headers) =>
	new Promise(resolve => {
		const url = new URL(`${origin}/api/rooms/${code}/socket`)

		const request = httpRequest({
			host: url.hostname,
			port: url.port,
			path: url.pathname,
			headers: {
				Connection: "Upgrade",
				Upgrade: "websocket",
				"Sec-WebSocket-Version": "13",
				"Sec-WebSocket-Key": randomBytes(16).toString("base64"),
				...headers,
			},
		})

		request.on("upgrade", (response, socket) => {
			socket.destroy()
			resolve({ status: response.statusCode, upgraded: true })
		})

		request.on("response", response => {
			let body = ""
			response.on("data", chunk => (body += chunk))
			response.on("end", () => resolve({ status: response.statusCode, upgraded: false, body }))
		})

		request.on("error", error => resolve({ status: 0, upgraded: false, error: error.message }))
		request.end()
	})

// Sockets ---------------------------------------------------------------------

const connect = (log, code, seat, cookie) =>
	new Promise((resolve, reject) => {
		const socketUrl = `${origin.replace(/^http/, "ws")}/api/rooms/${code}/socket`
		const ws = new WebSocket(socketUrl, { headers: { Origin: origin, Cookie: cookie } })

		const key = log.sockets[seat]
			? `${seat}#${Object.keys(log.sockets).filter(name => name.startsWith(seat)).length + 1}`
			: seat

		const client = {
			seat,
			key,
			ws,
			cookie,
			frames: [],
			listeners: new Set(),
			closed: null,
			latest: null,
		}

		log.sockets[key] = { seat, frames: client.frames, closed: null }

		ws.onmessage = event => {
			const text = String(event.data)
			const frame = JSON.parse(text)

			const entry = {
				at: now(),
				t: performance.now(),
				bytes: text.length,
				sha256: sha256(text),
				frame: elideBoard(frame),
			}

			Object.defineProperty(entry, "raw", { value: frame, enumerable: false })
			client.frames.push(entry)

			if (frame.kind === "snapshot") client.latest = frame

			for (const listener of client.listeners) listener()
		}

		ws.onclose = event => {
			client.closed = { at: now(), code: event.code, reason: event.reason }
			log.sockets[key].closed = client.closed

			for (const listener of client.listeners) listener()
		}

		ws.onopen = () => resolve(client)
		ws.onerror = () => reject(new Error(`socket for ${seat} failed`))
	})

const isOpen = client => client.ws.readyState === WebSocket.OPEN

/** Resolves with the first frame at or after `from` that satisfies `predicate`. */
const waitFrame = (client, predicate, from, timeout = frameTimeout) =>
	new Promise((resolve, reject) => {
		let cursor = from

		const scan = () => {
			for (; cursor < client.frames.length; cursor++) {
				const entry = client.frames[cursor]

				if (predicate(entry.raw)) {
					cleanup()
					resolve(entry)

					return
				}
			}

			if (client.closed) {
				cleanup()
				reject(new Error(`${client.key} closed before the expected frame`))
			}
		}

		const timer = setTimeout(() => {
			cleanup()
			reject(new Error(`${client.key} timed out waiting for a frame`))
		}, timeout)

		const cleanup = () => {
			clearTimeout(timer)
			client.listeners.delete(scan)
		}

		client.listeners.add(scan)
		scan()
	})

const firstView = client => waitFrame(client, frame => frame.kind === "snapshot", 0)

const replyId = frame => (frame.kind === "accepted" ? frame.id : someValue(frame.id))

let nextId = 1

/** Sends one message and waits for the caller's reply and, if accepted, a fresh view on every open socket. */
const send = async (log, client, clients, message, label = message.kind) => {
	const marks = new Map(clients.map(each => [each, each.frames.length]))
	const started = performance.now()
	client.ws.send(JSON.stringify(message))

	const reply = await waitFrame(
		client,
		frame =>
			(frame.kind === "accepted" || frame.kind === "rejected") && replyId(frame) === message.id,
		marks.get(client),
	)

	let views = []
	const opened = clients.filter(isOpen)

	if (reply.raw.kind === "accepted")
		views = await Promise.all(
			opened.map(each => waitFrame(each, frame => frame.kind === "snapshot", marks.get(each))),
		)

	// The plan's metric: submit to the last socket's View. A rejection has no Views, so it times the reply.
	const elapsed = (views.length > 0 ? Math.max(...views.map(view => view.t)) : reply.t) - started
	const own = views[opened.indexOf(client)]

	const timing = {
		acceptedMs: reply.t - started,
		senderViewMs: own ? own.t - started : null,
		otherViewsMs: views.filter(view => view !== own).map(view => view.t - started),
	}

	record(log, {
		send: label,
		seat: client.seat,
		id: message.id,
		reply: reply.frame,
		views: views.map(view => ({ version: view.raw.version, viewer: view.raw.stage.viewer })),
		elapsedMs: Number(elapsed.toFixed(3)),
	})

	return { reply: reply.raw, elapsed, timing }
}

const submit = (log, client, clients, attempt, label) =>
	send(
		log,
		client,
		clients,
		{ kind: "submit", id: nextId++, attempt },
		label ?? attemptLabel(attempt),
	)

const attemptLabel = attempt =>
	attempt.placement
		? `place-${attempt.placement.kind}`
		: attempt.kind === "build"
			? `build-${attempt.target.kind}`
			: attempt.kind

// Privacy audit ----------------------------------------------------------------

const allowedVectors = [
	/^view\.own\./,
	/^view\.own$/,
	/^view\.bank(\.|$)/,
	/^view\.piles$/,
	/^action\..*exchange\./,
	/^view\.phase\.offer\./,
	/^view\.turn\./,
]

const serverOnlyKeys = new Set([
	"remaining",
	"activity",
	"request",
	"placements",
	"hash",
	"secret",
	"awards",
])

const isVector = value =>
	value &&
	typeof value === "object" &&
	!Array.isArray(value) &&
	resources.every(resource => resource in value)

/** Lists every way a view frame could expose more than its viewer may see. */
const audit = (frame, seat) => {
	const problems = []

	if (frame.kind !== "snapshot") return problems
	const stage = frame.stage

	if (stage.viewer !== seat) problems.push(`viewer ${stage.viewer} on ${seat}'s socket`)

	if (stage.kind !== "lobby" && stage.view.own.id !== seat)
		problems.push(`own seat ${stage.view.own.id} on ${seat}'s socket`)

	const walk = (value, path) => {
		if (!value || typeof value !== "object") return

		if (Array.isArray(value)) {
			value.forEach((item, index) => walk(item, `${path}[${index}]`))

			return
		}

		for (const [key, child] of Object.entries(value)) {
			const at = path ? `${path}.${key}` : key

			if (key === "hand" && at !== "view.own.hand") problems.push(`hand at ${at}`)

			if ((key === "ready" || key === "new") && !at.startsWith("view.own.development"))
				problems.push(`development cards at ${at}`)

			if (serverOnlyKeys.has(key)) problems.push(`server-only key at ${at}`)

			if (isVector(child) && !allowedVectors.some(pattern => pattern.test(at)))
				problems.push(`resource breakdown at ${at}`)

			walk(child, at)
		}
	}

	const { board: _board, ...rest } = stage
	walk(rest, "")

	return problems
}

const auditAll = (log, clients) => {
	const problems = []
	let frames = 0

	for (const client of clients)
		for (const entry of client.frames) {
			frames++

			for (const problem of audit(entry.raw, client.seat))
				problems.push(`${client.key}: ${problem}`)
		}

	return { frames, problems }
}

// Game driving -------------------------------------------------------------------

const discardFrom = (hand, required) => {
	const left = { ...hand }
	const cards = Object.fromEntries(resources.map(resource => [resource, 0]))

	for (let count = 0; count < required; count++) {
		const resource = resources.reduce((best, each) => (left[each] > left[best] ? each : best))
		left[resource]--
		cards[resource]++
	}

	return cards
}

/** The attempt this viewer would take now, or undefined when its view offers none. */
const chooseAttempt = (frame, { build = false } = {}) => {
	if (!frame || frame.kind !== "snapshot") return undefined
	const { stage } = frame

	if (stage.kind === "setup") {
		const progress = stage.view.progress

		if (progress.kind === "settlement")
			return {
				expected: progress.expected,
				seat: stage.viewer,
				placement: { kind: "settlement", vertex: progress.legalVertices[0] },
			}

		if (progress.kind === "road")
			return {
				expected: progress.expected,
				seat: stage.viewer,
				placement: { kind: "road", edge: progress.legalEdges[0] },
			}

		return undefined
	}

	if (stage.kind !== "playing") return undefined
	const turn = stage.view.turn

	switch (turn.kind) {
		case "awaiting-roll":
			return turn.roll
		case "actions":
			return build && turn.builds.length > 0 ? turn.builds[0] : turn.endTurn
		case "discarding":
			return {
				kind: "discard",
				expected: turn.expected,
				cards: discardFrom(stage.view.own.hand, turn.required),
			}
		case "moving-robber":
			return turn.moves[0]
		case "choosing-victim":
			return turn.choices[0]
		case "free-roads":
			return turn.roads[0]
		case "responding":
			return turn.decline
		case "offering":
			return turn.close
		default:
			return undefined
	}
}

const actor = clients => clients.find(client => isOpen(client) && chooseAttempt(client.latest))

/** Plays the next available attempt. Returns false when no seat can act. */
const playOne = async (log, clients, options) => {
	const client = actor(clients)

	if (!client) return false
	const attempt = chooseAttempt(client.latest, options)
	const { reply } = await submit(log, client, clients, attempt)

	if (reply.kind !== "accepted")
		throw new Error(
			`${client.seat} ${attemptLabel(attempt)} rejected: ${JSON.stringify(reply.reason)}`,
		)

	return true
}

const phaseOf = client =>
	client.latest?.stage.kind === "playing" ? client.latest.stage.view.phase : undefined

const activeSeat = clients => phaseOf(clients[0])?.seat

/** Plays until `count` turns have ended, counted by awaiting-roll handoffs. */
const playTurns = async (log, clients, count, options) => {
	let ended = 0

	while (ended < count) {
		const before = activeSeat(clients)

		if (!(await playOne(log, clients, options))) throw new Error("no seat can act")
		const after = phaseOf(clients[0])

		if (after?.kind === "awaiting-roll" && after.seat !== before) ended++
	}
}

/** Creates a room, claims `count` seats, connects them, and starts placement. */
const openRoom = async (log, count) => {
	const created = await createRoom(log)
	const cookies = { A: created.cookie }

	for (const seat of seats.slice(1, count))
		cookies[seat] = (await claimSeat(log, created.code, seat)).cookie
	const clients = []

	for (const seat of seats.slice(0, count))
		clients.push(await connect(log, created.code, seat, cookies[seat]))

	await Promise.all(
		clients.map(client =>
			waitFrame(
				client,
				frame =>
					frame.kind === "snapshot" &&
					frame.stage.kind === "lobby" &&
					frame.stage.seats.filter(each => each.claimed).length === count,
				0,
			),
		),
	)

	return { code: created.code, cookies, clients }
}

const startRoom = (log, clients) => send(log, clients[0], clients, { kind: "start", id: nextId++ })

/** Plays the whole placement, and says which seat the room drew to go first. */
const playSetup = async (log, clients) => {
	const { seat } = actor(clients)

	while (clients[0].latest.stage.kind === "setup") await playOne(log, clients)

	return seat
}

const closeAll = async clients => {
	for (const client of clients) if (isOpen(client)) client.ws.close(1000, "probe done")
	await sleep(200)
}

const versionOf = client => client.latest?.version

const revisionOf = client =>
	client.latest?.stage.kind === "playing" ? client.latest.stage.view.revision : undefined

const quiet = async (clients, marks, ms = 1000) => {
	await sleep(ms)

	return clients.flatMap(client =>
		client.frames.slice(marks.get(client)).map(entry => ({ seat: client.key, frame: entry.frame })),
	)
}

const marksOf = clients => new Map(clients.map(client => [client, client.frames.length]))

// Lanes -------------------------------------------------------------------------

const lanes = {
	async smoke(log) {
		const { clients } = await openRoom(log, 3)
		const marks = marksOf(clients)
		const { reply } = await startRoom(log, clients)

		const views = clients.map(client =>
			client.frames.slice(marks.get(client)).filter(entry => entry.raw.kind === "snapshot"),
		)

		const accepted = clients[0].frames
			.slice(marks.get(clients[0]))
			.filter(entry => entry.raw.kind === "accepted")

		console.log(`accepted to ${clients[0].seat}: ${accepted.length}`)

		for (const [index, client] of clients.entries())
			console.log(
				`view on ${client.seat}: ${views[index].map(entry => `viewer=${entry.raw.stage.viewer} kind=${entry.raw.stage.kind}`).join(", ")}`,
			)

		check(
			log,
			"caller receives exactly one accepted",
			reply.kind === "accepted" && accepted.length === 1,
		)
		check(
			log,
			"each socket receives one view for its own seat",
			views.every(
				(list, index) => list.length === 1 && list[0].raw.stage.viewer === clients[index].seat,
			),
		)
		await closeAll(clients)
	},

	async claim(log) {
		const created = await createRoom(log)
		// Each claim names a later or taken seat; the room assigns the lowest free one.
		const b = await claimSeat(log, created.code, "D")
		const c = await claimSeat(log, created.code, "B")
		const claimed = [created.seat, b.seat, c.seat]
		check(
			log,
			"create and two claims return seats A, B, and C, whatever seat each claim names",
			created.status === 200 && b.status === 200 && c.status === 200 && claimed.join() === "A,B,C",
			{ claimed },
		)

		const attributes = [created.setCookie, b.setCookie, c.setCookie].every(
			header =>
				/HttpOnly/.test(header) &&
				/Secure/.test(header) &&
				/SameSite=Strict/.test(header) &&
				/Max-Age=2592000/.test(header) &&
				header.includes(`Path=/api/rooms/${created.code}`),
		)

		check(
			log,
			"every seat cookie is HttpOnly, Secure, SameSite=Strict, kept 30 days, and scoped to the room",
			attributes,
		)
		const secrets = [created.cookie, b.cookie, c.cookie].map(cookie => cookie.split("=")[1])
		check(
			log,
			"seat secrets are distinct 256-bit hex values",
			new Set(secrets).size === 3 && secrets.every(secret => /^[0-9a-f]{64}$/.test(secret)),
		)
		check(log, "room code holds 128 bits of base32", /^[a-z2-7]{26}$/.test(created.code))
		const missing = await claimSeat(log, "aaaaaaaaaaaaaaaaaaaaaaaaaa", "B")
		check(
			log,
			"claiming in a room that does not exist is refused",
			missing.status === 404 && missing.body.kind === "no-room",
		)
		const held = await claimSeat(log, created.code, "D", { Origin: origin, Cookie: created.cookie })
		check(
			log,
			"a second claim from a browser holding seat A returns A and sets no cookie",
			held.status === 200 && held.body.seat === "A" && !held.setCookie,
			{ status: held.status, body: held.body, setCookie: held.setCookie },
		)

		const stale = await claimSeat(log, created.code, "D", {
			Origin: origin,
			Cookie: `settle-seat=${randomBytes(32).toString("hex")}`,
		})

		check(
			log,
			"a stale seat cookie still allows a fresh claim",
			stale.status === 200 && stale.body.seat === "D" && Boolean(stale.setCookie),
			{ status: stale.status, body: stale.body },
		)

		const full = await claimSeat(log, created.code, "B")
		check(
			log,
			"a claim in a full room is refused",
			full.status === 409 && full.body.kind === "seat-taken" && !full.setCookie,
			{ status: full.status, body: full.body },
		)

		const hostSocket = await rawUpgrade(created.code, { Origin: origin, Cookie: created.cookie })
		check(log, "the host's original cookie still opens a socket", hostSocket.upgraded, hostSocket)
		const crossSite = await claimSeat(log, created.code, "D", { Origin: "https://evil.example" })
		check(log, "a cross-site claim is refused", crossSite.status === 403 && !crossSite.setCookie)
	},

	async auth(log) {
		const first = await createRoom(log)
		const second = await createRoom(log)
		const none = await rawUpgrade(first.code, { Origin: origin })
		record(log, { upgrade: "no cookie", ...none })
		const foreign = await rawUpgrade(first.code, { Origin: origin, Cookie: second.cookie })
		record(log, { upgrade: "another room's cookie", ...foreign })

		const forged = await rawUpgrade(first.code, {
			Origin: origin,
			Cookie: `settle-seat=${randomBytes(32).toString("hex")}`,
		})

		record(log, { upgrade: "random secret", ...forged })
		const own = await rawUpgrade(first.code, { Origin: origin, Cookie: first.cookie })
		record(log, { upgrade: "own cookie (control)", ...own })
		check(log, "upgrade with no cookie is refused", !none.upgraded && none.status === 401, none)
		check(
			log,
			"upgrade with another room's cookie is refused",
			!foreign.upgraded && foreign.status === 401,
			foreign,
		)
		check(
			log,
			"upgrade with a random secret is refused",
			!forged.upgraded && forged.status === 401,
			forged,
		)
		check(
			log,
			"control: upgrade with the room's own cookie succeeds",
			own.upgraded && own.status === 101,
			own,
		)
	},

	async origin(log) {
		const created = await createRoom(log)

		const cross = await rawUpgrade(created.code, {
			Origin: "https://evil.example",
			Cookie: created.cookie,
		})

		record(log, { upgrade: "cross-site Origin", ...cross })

		const lookalike = await rawUpgrade(created.code, {
			Origin: `${origin}.evil.example`,
			Cookie: created.cookie,
		})

		record(log, { upgrade: "lookalike Origin", ...lookalike })
		const absent = await rawUpgrade(created.code, { Cookie: created.cookie })
		record(log, { upgrade: "no Origin", ...absent })
		const own = await rawUpgrade(created.code, { Origin: origin, Cookie: created.cookie })
		record(log, { upgrade: "same Origin (control)", ...own })
		check(
			log,
			"cross-site Origin upgrade is refused",
			!cross.upgraded && cross.status === 403,
			cross,
		)
		check(
			log,
			"lookalike Origin upgrade is refused",
			!lookalike.upgraded && lookalike.status === 403,
			lookalike,
		)
		check(
			log,
			"upgrade without Origin is refused",
			!absent.upgraded && absent.status === 403,
			absent,
		)
		check(log, "control: same-origin upgrade succeeds", own.upgraded && own.status === 101, own)
	},

	async turns(log) {
		const { clients } = await openRoom(log, 3)
		await startRoom(log, clients)
		const first = await playSetup(log, clients)
		check(
			log,
			"setup hands off to the seat that placed first, awaiting its roll",
			phaseOf(clients[0])?.kind === "awaiting-roll" && phaseOf(clients[0])?.seat === first,
			{ first, phase: phaseOf(clients[0]) },
		)
		await playTurns(log, clients, 2)
		const phase = phaseOf(clients[0])
		check(
			log,
			"two full turns end with the third seat in turn awaiting roll",
			phase?.kind === "awaiting-roll" && phase.seat === seats[(seats.indexOf(first) + 2) % 3],
			{ phase },
		)
		const { frames, problems } = auditAll(log, clients)
		check(
			log,
			"every frame's viewer matches its socket and no frame holds another seat's resource breakdown",
			problems.length === 0 && frames > 0,
			{ frames, problems },
		)

		// Control: the auditor must flag a planted opponent hand, viewer mismatch, and deck.
		const planted = structuredClone(clients[0].latest)
		planted.stage.view.seats[1].hand = clients[1].latest.stage.view.own.hand
		planted.stage.view.remaining = ["knight"]
		const plantedProblems = audit(planted, "B")
		check(log, "control: the auditor flags a planted leak", plantedProblems.length >= 3, {
			plantedProblems,
		})

		const ownHands = clients.map(client => ({
			seat: client.seat,
			own: client.latest.stage.view.own.hand,
			counts: client.latest.stage.view.seats.map(seat => [seat.id, seat.handCount]),
		}))

		const consistent = ownHands.every(({ seat, own }) =>
			ownHands.every(
				other =>
					other.counts.find(([id]) => id === seat)[1] ===
					resources.reduce((sum, resource) => sum + own[resource], 0),
			),
		)

		check(log, "each seat's public count equals the hand only that seat sees", consistent, {
			ownHands,
		})
		await closeAll(clients)
	},

	async "forged-seat"(log) {
		const { clients } = await openRoom(log, 3)
		await startRoom(log, clients)
		// The room draws who rolls first, so the forger is any other seat.
		const first = await playSetup(log, clients)
		const roller = clients.find(client => client.seat === first)
		const forger = clients.find(client => client !== roller)
		const roll = roller.latest.stage.view.turn
		check(log, "the first seat holds a captured roll attempt", roll.kind === "awaiting-roll", {
			first,
			turn: roll.kind,
		})
		const before = { version: versionOf(roller), revision: revisionOf(roller) }
		const marks = marksOf(clients)
		const { reply } = await submit(log, forger, clients, roll.roll, "forged-roll")
		const extra = await quiet(clients, marks)
		const after = { version: versionOf(roller), revision: revisionOf(roller) }
		check(
			log,
			"another seat that sends it receives Rejected wrong-seat",
			reply.kind === "rejected" && reply.reason.kind === "wrong-seat",
			{ forger: forger.seat, reply },
		)
		check(
			log,
			"no socket receives a new view",
			extra.every(entry => entry.frame.kind !== "snapshot"),
			{ frames: extra },
		)
		check(
			log,
			"revision and room version are unchanged",
			before.version === after.version && before.revision === after.revision,
			{ before, after },
		)

		const { reply: real } = await submit(
			log,
			roller,
			clients,
			roll.roll,
			"the first seat rolls with the same captured attempt",
		)

		check(
			log,
			"the first seat's own captured roll is still current and accepted",
			real.kind === "accepted",
			{
				reply: real,
			},
		)
		await closeAll(clients)
	},

	async duplicate(log) {
		let clients
		let a
		let attempt

		// A random board can leave seat A without road resources; each retry is a new room and board.
		for (let room = 0; room < 3 && !attempt; room++) {
			if (clients) await closeAll(clients)
			clients = (await openRoom(log, 3)).clients
			await startRoom(log, clients)
			await playSetup(log, clients)
			a = clients[0]

			for (let guard = 0; guard < 300 && !attempt; guard++) {
				const turn = a.latest.stage.view.turn

				if (turn.kind === "actions")
					attempt = turn.builds.find(build => build.target.kind === "road") ?? turn.builds[0]

				if (attempt) break

				// Trade with the bank for whichever road resource seat A lacks, when its view offers one.
				const hand = a.latest.stage.view.own.hand
				const missing = ["brick", "lumber"].find(resource => hand[resource] === 0)

				const trade =
					turn.kind === "actions" && missing
						? turn.maritime.find(exchange => exchange.terms.receive[missing] > 0)
						: undefined

				if (trade) await submit(log, a, clients, trade)
				else await playOne(log, clients)
			}

			record(log, { room, foundBuild: Boolean(attempt) })
		}

		check(log, "seat A reaches a turn with a build attempt", Boolean(attempt), { attempt })

		if (attempt) {
			const roads = stage => stage.view.roads.length
			const before = roads(a.latest.stage)
			const first = await submit(log, a, clients, attempt, `build-${attempt.target.kind} #1`)
			const second = await submit(log, a, clients, attempt, `build-${attempt.target.kind} #2`)

			const pieces = stage =>
				attempt.target.kind === "road"
					? stage.view.roads.filter(road => road.edge === attempt.target.edge).length
					: stage.view.buildings.filter(building => building.vertex === attempt.target.vertex)
							.length

			check(log, "the first submit is accepted", first.reply.kind === "accepted", {
				reply: first.reply,
			})
			check(
				log,
				"the second is rejected as stale",
				second.reply.kind === "rejected" &&
					second.reply.reason.kind === "turn" &&
					second.reply.reason.reason.kind === "stale-token",
				{ reply: second.reply },
			)
			check(
				log,
				"exactly one piece exists at the target",
				clients.every(client => pieces(client.latest.stage) === 1),
				{ target: attempt.target, roadsBefore: before, roadsAfter: roads(a.latest.stage) },
			)
		}

		await closeAll(clients)
	},

	async hibernate(log) {
		const { clients } = await openRoom(log, 3)
		await startRoom(log, clients)
		await playSetup(log, clients)
		await playOne(log, clients)
		const before = { version: versionOf(clients[0]), revision: revisionOf(clients[0]) }
		record(log, { idle: idleSeconds, before })
		await sleep(idleSeconds * 1000)

		const openAfterIdle = clients.map(client => ({
			seat: client.seat,
			open: isOpen(client),
			closed: client.closed,
		}))

		const client = actor(clients)
		const attempt = chooseAttempt(client.latest)

		const { reply, elapsed } = await submit(
			log,
			client,
			clients,
			attempt,
			`${attemptLabel(attempt)} after idle`,
		)

		const after = { version: versionOf(clients[0]), revision: revisionOf(clients[0]) }
		check(
			log,
			`all sockets stay open through ${idleSeconds} s idle`,
			openAfterIdle.every(entry => entry.open),
			{ openAfterIdle },
		)
		check(
			log,
			"the submit after idle is accepted and every socket receives a view",
			reply.kind === "accepted" && clients.every(each => versionOf(each) === after.version),
			{ reply, elapsedMs: elapsed },
		)
		check(
			log,
			"version and revision continue from the stored values",
			after.version === before.version + 1 && after.revision > before.revision,
			{ before, after },
		)
		await closeAll(clients)
	},

	async reconnect(log) {
		const { code, cookies, clients } = await openRoom(log, 3)
		await startRoom(log, clients)
		await playSetup(log, clients)
		await playOne(log, clients)
		// A seat with nothing to do now, so the others can play on while it is gone.
		const b = clients.find(client => !chooseAttempt(client.latest))
		b.ws.close(1000, "probe reconnect")
		await sleep(300)
		const others = clients.filter(client => client !== b)
		await playOne(log, others)
		const current = { version: versionOf(clients[0]), revision: revisionOf(clients[0]) }
		const again = await connect(log, code, b.seat, cookies[b.seat])
		const first = await firstView(again)
		const firstFrame = again.frames[0]
		check(log, "the first frame after reconnect is a view", firstFrame === first, {
			kind: firstFrame?.raw.kind,
		})
		check(
			log,
			"it is that seat's view",
			first.raw.stage.viewer === b.seat && first.raw.stage.view.own.id === b.seat,
		)
		check(
			log,
			"it is at the current version and revision",
			first.raw.version === current.version && first.raw.stage.view.revision === current.revision,
			{
				current,
				received: { version: first.raw.version, revision: first.raw.stage.view.revision },
			},
		)
		check(
			log,
			"the reconnected view is not stale relative to what that seat missed",
			first.raw.version > versionOf(b),
			{ missedFrom: versionOf(b) },
		)
		await closeAll([...others, again])
	},

	async malformed(log) {
		const { code, cookies, clients } = await openRoom(log, 3)
		await startRoom(log, clients)
		const [a, b, c] = clients
		const before = versionOf(a)

		const expectReply = async (client, text, label) => {
			const marks = marksOf(clients)
			client.ws.send(text)

			const reply = await waitFrame(
				client,
				frame => frame.kind === "rejected",
				marks.get(client),
			).catch(error => ({ error: error.message }))

			await sleep(500)
			const extra = await quiet(clients, marks, 0)
			record(log, {
				send: label,
				bytes: text.length,
				reply: reply.frame ?? reply,
				framesAfter: extra,
			})

			return { reply: reply.raw, extra }
		}

		const json = await expectReply(b, "{not json", "malformed JSON")
		check(
			log,
			"malformed JSON is rejected",
			json.reply?.kind === "rejected" && json.reply.reason.kind === "malformed",
			{ reply: json.reply },
		)
		const unknown = await expectReply(b, JSON.stringify({ kind: "explode", id: 7 }), "unknown kind")
		check(
			log,
			"an unknown message kind is rejected",
			unknown.reply?.kind === "rejected" && unknown.reply.reason.kind === "malformed",
			{ reply: unknown.reply },
		)
		check(log, "after the bad frames B's socket is still open", isOpen(b))
		const big = "x".repeat(1024 * 1024)
		const large = await expectReply(c, big, "1 MiB frame")
		await sleep(500)
		check(
			log,
			"the 1 MiB frame is rejected or closes only its sender",
			(large.reply?.kind === "rejected" && large.reply.reason.kind === "too-large") ||
				Boolean(c.closed),
			{ reply: large.reply, senderClosed: c.closed },
		)
		check(log, "the other sockets stay open", isOpen(a) && isOpen(b), { a: a.closed, b: b.closed })
		check(
			log,
			"no bad frame produced a view",
			[json, unknown, large].every(entry =>
				entry.extra.every(frame => frame.frame.kind !== "snapshot"),
			),
		)
		const again = await connect(log, code, "C", cookies.C)
		const view = await firstView(again)
		check(
			log,
			"the room version is unchanged",
			view.raw.version === before && versionOf(a) === before,
			{ before, after: view.raw.version },
		)
		await closeAll([a, b, again])
	},

	async bench(log) {
		const runs = Number(values.runs)
		const perRun = Number(values.submits)
		const { clients } = await openRoom(log, 4)
		await startRoom(log, clients)
		await playSetup(log, clients)
		await playTurns(log, clients, 4)
		log.bench = { runs: [], seats: 4, submitsPerRun: perRun, idleSeconds }
		const stepsBefore = log.steps.length

		for (let run = 0; run < runs; run++) {
			const warm = []
			const timings = []

			for (let index = 0; index < perRun; index++) {
				const client = actor(clients)
				const { elapsed, timing } = await submit(log, client, clients, chooseAttempt(client.latest))
				warm.push(elapsed)
				timings.push(timing)
			}

			await sleep(idleSeconds * 1000)
			const client = actor(clients)
			const { elapsed: wake } = await submit(log, client, clients, chooseAttempt(client.latest))
			log.bench.runs.push({ run, warm, wake, timings })
			console.log(
				`run ${run}: warm median ${median(warm).toFixed(2)} ms, wake ${wake.toFixed(2)} ms`,
			)
		}

		log.steps.splice(stepsBefore)
		const kept = log.bench.runs.slice(1)
		const warmAll = kept.flatMap(run => run.warm)
		const wakeAll = kept.map(run => run.wake)
		const runMedians = kept.map(run => median(run.warm))
		log.bench.summary = {
			discarded: "run 0",
			warmMedianMs: median(warmAll),
			warmRunMedianSpreadMs: [Math.min(...runMedians), Math.max(...runMedians)],
			warmP90Ms: quantile(warmAll, 0.9),
			wakeMedianMs: median(wakeAll),
			wakeSpreadMs: [Math.min(...wakeAll), Math.max(...wakeAll)],
			// Where the time goes: the caller's Accepted, the caller's own View, and the other sockets' Views.
			breakdownMedianMs: {
				accepted: median(kept.flatMap(run => run.timings.map(each => each.acceptedMs))),
				senderView: median(kept.flatMap(run => run.timings.map(each => each.senderViewMs))),
				otherViews: median(kept.flatMap(run => run.timings.flatMap(each => each.otherViewsMs))),
			},
			senderViewOver35Ms: kept.flatMap(run => run.timings).filter(each => each.senderViewMs >= 35)
				.length,
			otherViewsOver35Ms: kept
				.flatMap(run => run.timings.flatMap(each => each.otherViewsMs))
				.filter(ms => ms >= 35).length,
		}
		check(
			log,
			"warm median is at most 50 ms",
			log.bench.summary.warmMedianMs <= 50,
			log.bench.summary,
		)
		check(
			log,
			"wake median is at most 500 ms",
			log.bench.summary.wakeMedianMs <= 500,
			log.bench.summary,
		)
		await closeAll(clients)
	},
}

const quantile = (list, q) => {
	const sorted = [...list].sort((left, right) => left - right)

	return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
}

const median = list => {
	const sorted = [...list].sort((left, right) => left - right)
	const middle = Math.floor(sorted.length / 2)

	return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const fileNames = {
	smoke: "smoke.json",
	claim: "claim.json",
	auth: "auth.json",
	origin: "origin.json",
	turns: "turns.json",
	"forged-seat": "forged-seat.json",
	duplicate: "duplicate.json",
	hibernate: "hibernate.json",
	reconnect: "reconnect.json",
	malformed: "malformed.json",
	bench: "bench.json",
}

const run = async lane => {
	const log = transcript(lane)

	try {
		await lanes[lane](log)
	} catch (error) {
		check(log, "lane completed without error", false, { error: String(error?.stack ?? error) })
	}

	return finish(
		log,
		lane === positionals[0] && values.out ? values.out : join(values.dir, fileNames[lane]),
	)
}

const [lane] = positionals

if (lane === "all") {
	const results = []

	for (const each of Object.keys(lanes).filter(name => name !== "bench"))
		results.push(await run(each))
	process.exit(results.every(Boolean) ? 0 : 1)
} else if (lanes[lane]) process.exit((await run(lane)) ? 0 : 1)
else {
	console.error(`Unknown lane ${lane}. Lanes: ${Object.keys(lanes).join(", ")}, all`)
	process.exit(2)
}
