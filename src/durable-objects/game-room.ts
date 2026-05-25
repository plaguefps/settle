import type { GamePublicState } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import { Result } from "better-result"
import { DurableObject, type Env } from "cloudflare:workers"
import {
	IDLE_SINCE_STORAGE_KEY,
	ROOM_IDLE_CLEANUP_MS,
	syncRoomAlarms,
} from "@/durable-objects/sync-turn-alarm"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { appErrorResponse, toWireError, validationResponse } from "@/errors/serialize"
import {
	createEnvelope,
	initRoomBodySchema,
	joinRoomBodySchema,
	parseGameAction,
	parseMessage,
	roomSettingsSchema,
} from "@/game/protocol/messages"
import {
	initialBankStock,
	processExpiredTradeOffers,
	TRADE_OFFER_TIMEOUT_MS,
} from "@/game/rules/trade"
import { applyAction, createInitialGameState, PLAYER_COLORS } from "@/game/state/apply-action"
import { appendLog } from "@/game/state/game-log"
import { toPlayerPrivateState, toPublicState } from "@/game/state/types"
import { autoTurnAction, autoTurnActionPlayerId, getTurnTimerDeadline } from "@/game/turn-timer"
import { MAX_PLAYERS } from "@/game/types"
import { parseRequestBody } from "@/lib/parse-request-body"

type SessionAttachment = {
	userId: string
	displayName: string
	reconnectToken: string
}

const RATE_LIMIT_MS = 100

/** Authoritative game room: HTTP bootstrap, WebSockets, alarms, and lobby registry sync. */
export class GameRoomDO extends DurableObject<Env> {
	private state: GameState | null = null
	private lastActionAt = new Map<string, number>()

	/** Restores persisted state and reconciles alarms before handling requests. */
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		void this.ctx.blockConcurrencyWhile(async () => {
			await this.load()
			await this.syncRoomAlarms()
		})
	}

	/**
	 * Room HTTP API (`/init`, `/join`, `/snapshot`) and WebSocket upgrade for live play.
	 */
	async fetch(request: Request): Promise<Response> {
		await this.ensureStateLoaded()

		const url = new URL(request.url)

		if (url.pathname === "/init" && request.method === "POST") {
			const bodyResult = await parseRequestBody(request, initRoomBodySchema, "Invalid init body")
			if (Result.isError(bodyResult)) return validationResponse(bodyResult.error)
			const body = bodyResult.value
			this.state = createInitialGameState(
				body.roomId,
				body.name,
				body.hostId,
				body.hostName,
				roomSettingsSchema.parse({}),
			)
			await this.persist()
			await this.markRoomIdleIfEmpty()
			return Response.json({ ok: true })
		}

		if (url.pathname === "/join" && request.method === "POST") {
			const bodyResult = await parseRequestBody(request, joinRoomBodySchema, "Invalid join body")
			if (Result.isError(bodyResult)) return validationResponse(bodyResult.error)
			const result = await this.joinRoom(bodyResult.value.userId, bodyResult.value.displayName)
			if (Result.isError(result)) return appErrorResponse(result.error)
			await this.persist()
			return Response.json({ ok: true })
		}

		if (url.pathname === "/snapshot") {
			if (!this.state) return Response.json({ error: "Room not found" }, { status: 404 })
			return Response.json(toPublicState(this.state))
		}

		if (request.headers.get("Upgrade") !== "websocket") {
			return new Response("Expected WebSocket", { status: 426 })
		}

		if (!this.state) {
			return new Response("Room not found", { status: 404 })
		}

		const userId = url.searchParams.get("userId") ?? ""
		const displayName = url.searchParams.get("displayName") ?? "Player"
		const reconnectToken = url.searchParams.get("token") ?? crypto.randomUUID()

		if (!this.state.players.some(p => p.userId === userId)) {
			const joinResult = await this.joinRoom(userId, displayName)
			if (Result.isError(joinResult)) {
				return new Response("Cannot join room", { status: 403 })
			}
		}

		const { "0": client, "1": server } = new WebSocketPair()
		this.ctx.acceptWebSocket(server)
		await this.clearRoomIdle()

		const attachment: SessionAttachment = {
			userId,
			displayName,
			reconnectToken,
		}
		server.serializeAttachment(attachment)

		await this.markPlayerConnected(userId)
		await this.broadcastState()
		await this.sendPrivateState(server, userId)

		return new Response(null, { status: 101, webSocket: client })
	}

	/** Applies client actions, heartbeats, and rate limits; broadcasts resulting state. */
	async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
		const attachment = ws.deserializeAttachment() as SessionAttachment
		const text = typeof message === "string" ? message : new TextDecoder().decode(message)
		const envelope = parseMessage(text)
		if (!envelope || envelope.type !== "action") return

		const now = Date.now()
		const last = this.lastActionAt.get(attachment.userId) ?? 0
		if (now - last < RATE_LIMIT_MS && envelope.name !== "heartbeat") {
			this.sendError(ws, { tag: "RateLimitError", message: "Too many actions" }, envelope.requestId)
			return
		}
		this.lastActionAt.set(attachment.userId, now)

		if (envelope.name === "heartbeat") {
			ws.send(JSON.stringify(createEnvelope("event", "pong", {}, envelope.requestId)))
			return
		}

		const state = await this.ensureStateLoaded()
		if (!state) return

		const parsed = parseGameAction(envelope.name, envelope.payload, state.phase)
		if (Result.isError(parsed)) {
			this.sendError(ws, toWireError(parsed.error), envelope.requestId)
			return
		}

		if (parsed.value.type === "invite_friend") {
			if (this.env.USER_SESSION) {
				const friendDoId = this.env.USER_SESSION.idFromName(parsed.value.friendId)
				const stub = this.env.USER_SESSION.get(friendDoId)
				await stub.fetch(
					new Request("https://internal/notify", {
						method: "POST",
						body: JSON.stringify({
							type: "room_invite",
							payload: {
								fromUserId: attachment.userId,
								roomId: state.roomId,
								roomName: state.name,
							},
						}),
					}),
				)
			}
			ws.send(
				JSON.stringify(
					createEnvelope("event", "ack", { action: envelope.name }, envelope.requestId),
				),
			)
			return
		}

		const result = applyAction(state, parsed.value, attachment.userId)
		if (Result.isError(result)) {
			this.sendError(ws, toWireError(result.error), envelope.requestId)
			return
		}

		this.state = this.ensureStateShape(result.value)
		await this.processTradeExpiries()
		await this.persist()
		await this.syncRoomAlarms()
		await this.syncRegistry()
		await this.broadcastState()
		await this.broadcastPrivateStates()

		if (parsed.value.type === "kick_player" && this.state) {
			await this.notifyUserSession(parsed.value.playerId, "room_kicked", {
				roomId: this.state.roomId,
			})
		}

		ws.send(
			JSON.stringify(createEnvelope("event", "ack", { action: envelope.name }, envelope.requestId)),
		)
	}

	/**
	 * Marks a player disconnected when their last socket closes.
	 * Lobby seats are retained until `kick_player`; starts idle cleanup when the room is empty.
	 */
	async webSocketClose(ws: WebSocket): Promise<void> {
		const state = await this.ensureStateLoaded()
		if (!state) return

		const attachment = ws.deserializeAttachment() as SessionAttachment | null
		const userId = attachment?.userId
		if (!userId) return

		if (this.isUserConnected(userId, ws)) return

		if (state.disconnectedUserIds.includes(userId)) return

		this.state = appendLog(state, { kind: "player_disconnected", userId })
		this.state = {
			...this.state,
			disconnectedUserIds: [...this.state.disconnectedUserIds, userId],
		}
		await this.persist()
		await this.broadcastState()

		if (this.state.players.some(p => p.userId === userId)) {
			await this.notifyUserSession(userId, "room_disconnected", {
				roomId: this.state.roomId,
				roomName: this.state.name,
			})
		}

		await this.markRoomIdleIfEmpty()
	}

	/** Fires on scheduled deadlines: idle room deletion, trade expiry, and turn-timer auto-actions. */
	async alarm(): Promise<void> {
		const now = Date.now()
		if (await this.maybeCleanupIdleRoom(now)) return
		let state = await this.ensureStateLoaded()
		if (!state) return
		let changed = false

		const tradeBefore = state.activeTradeOffers.length
		state = processExpiredTradeOffers(state, now)
		this.state = state
		if (state.activeTradeOffers.length !== tradeBefore) {
			changed = true
		}

		const turnDeadline = getTurnTimerDeadline(state)
		if (turnDeadline != null && turnDeadline <= now) {
			for (let step = 0; step < 12; step++) {
				const deadline = getTurnTimerDeadline(state)
				if (!deadline || deadline > now) break

				const action = autoTurnAction(state)
				if (!action) break

				const playerId = autoTurnActionPlayerId(state, action)
				if (!playerId) break

				const result = applyAction(state, action, playerId)
				if (Result.isError(result)) break

				state = this.ensureStateShape(result.value)
				this.state = state
				changed = true
			}
		}

		if (changed) {
			await this.persist()
			await this.syncRegistry()
			await this.broadcastState()
			await this.broadcastPrivateStates()
		}

		await this.syncRoomAlarms()
	}

	/** Returns whether `userId` still has another open socket (optionally ignoring `except`). */
	private isUserConnected(userId: string, except?: WebSocket): boolean {
		for (const ws of this.ctx.getWebSockets()) {
			if (ws === except) continue
			const attachment = ws.deserializeAttachment() as SessionAttachment | null
			if (attachment?.userId === userId) return true
		}
		return false
	}

	/** Clears disconnected status and notifies the user's session DO on reconnect. */
	private async markPlayerConnected(userId: string): Promise<void> {
		const state = await this.ensureStateLoaded()
		if (!state) return
		const wasDisconnected = state.disconnectedUserIds.includes(userId)
		if (!wasDisconnected) return
		this.state = appendLog(state, { kind: "player_reconnected", userId })
		this.state = {
			...this.state,
			disconnectedUserIds: this.state.disconnectedUserIds.filter(id => id !== userId),
		}
		await this.persist()
		await this.notifyUserSession(userId, "room_reconnected", { roomId: this.state.roomId })
	}

	/** Fills defaults for fields added after older persisted snapshots. */
	private ensureStateShape(state: GameState): GameState {
		return {
			...state,
			disconnectedUserIds: state.disconnectedUserIds ?? [],
			bankStock: state.bankStock ?? initialBankStock(),
			activeTradeOffers: state.activeTradeOffers.map(o => ({
				...o,
				offerAny: o.offerAny ?? false,
				requestAny: o.requestAny ?? false,
				createdAt: o.createdAt ?? Date.now(),
				expiresAt: o.expiresAt ?? Date.now() + TRADE_OFFER_TIMEOUT_MS,
				declinedBy: o.declinedBy ?? [],
			})),
		}
	}

	/** Removes expired trade offers and reschedules alarms when any were dropped. */
	private async processTradeExpiries() {
		const state = await this.ensureStateLoaded()
		if (!state) return
		const before = state.activeTradeOffers.length
		this.state = processExpiredTradeOffers(state, Date.now())
		if (this.state.activeTradeOffers.length !== before) {
			await this.persist()
		}
		await this.syncRoomAlarms()
	}

	/** Adds a player in lobby phase, or no-ops if they are already seated. */
	private async joinRoom(
		userId: string,
		displayName: string,
	): Promise<Result<void, RoomFullError | RoomNotFoundError>> {
		const state = await this.ensureStateLoaded()
		if (!state) {
			return Result.err(new RoomNotFoundError({ roomId: "unknown" }))
		}
		if (state.players.some(p => p.userId === userId)) {
			return Result.ok(undefined)
		}
		if (state.players.length >= MAX_PLAYERS) {
			return Result.err(
				new RoomFullError({
					roomId: state.roomId,
					maxPlayers: MAX_PLAYERS,
				}),
			)
		}
		if (state.phase !== "lobby") {
			return Result.err(
				new RoomFullError({
					roomId: state.roomId,
					maxPlayers: MAX_PLAYERS,
				}),
			)
		}
		const color = PLAYER_COLORS[state.players.length] ?? "#888"
		this.state = {
			...state,
			players: [...state.players, { userId, displayName, isHost: false, ready: false, color }],
		}
		return Result.ok(undefined)
	}

	/** Pushes a viewer-specific public state envelope to every connected socket. */
	private async broadcastState() {
		const state = await this.ensureStateLoaded()
		if (!state) return
		for (const ws of this.ctx.getWebSockets()) {
			const attachment = ws.deserializeAttachment() as SessionAttachment | null
			const viewerUserId = attachment?.userId
			const publicState = toPublicState(state, viewerUserId)
			const msg = JSON.stringify(createEnvelope("event", "state", publicState))
			Result.try(() => ws.send(msg))
		}
	}

	/** Sends hidden VP and hand data to a single client. */
	private async sendPrivateState(ws: WebSocket, userId: string) {
		const state = await this.ensureStateLoaded()
		if (!state) return
		const privateState = toPlayerPrivateState(state, userId)
		if (!privateState) return
		ws.send(JSON.stringify(createEnvelope("event", "private", privateState)))
	}

	/** Refreshes per-player private state on all open sockets. */
	private async broadcastPrivateStates() {
		for (const ws of this.ctx.getWebSockets()) {
			const attachment = ws.deserializeAttachment() as SessionAttachment | null
			if (attachment?.userId) {
				await this.sendPrivateState(ws, attachment.userId)
			}
		}
	}

	/** Sends a domain error envelope tied to the originating action request. */
	private sendError(ws: WebSocket, error: Record<string, unknown>, requestId?: string) {
		ws.send(JSON.stringify(createEnvelope("error", "domain", error, requestId)))
	}

	/** True when at least one WebSocket is accepted on this object. */
	private hasActiveConnections(): boolean {
		return this.ctx.getWebSockets().length > 0
	}

	/** Cancels the idle-since marker when a client connects. */
	private async clearRoomIdle(): Promise<void> {
		await this.ctx.storage.delete(IDLE_SINCE_STORAGE_KEY)
		await this.syncRoomAlarms()
	}

	/** Records when the room became connectionless and schedules idle cleanup. */
	private async markRoomIdleIfEmpty(): Promise<void> {
		if (this.hasActiveConnections() || !(await this.ensureStateLoaded())) return
		const existing = await this.ctx.storage.get<number>(IDLE_SINCE_STORAGE_KEY)
		if (existing == null) {
			await this.ctx.storage.put(IDLE_SINCE_STORAGE_KEY, Date.now())
		}
		await this.syncRoomAlarms()
	}

	/**
	 * Deletes the room when it has been empty for {@link ROOM_IDLE_CLEANUP_MS}.
	 * @returns `true` if the object was wiped and alarm handling should stop.
	 */
	private async maybeCleanupIdleRoom(now: number): Promise<boolean> {
		if (this.hasActiveConnections()) return false

		const idleSince = await this.ctx.storage.get<number>(IDLE_SINCE_STORAGE_KEY)
		if (idleSince == null) return false
		if (now < idleSince + ROOM_IDLE_CLEANUP_MS) return false

		await this.cleanupRoom()
		return true
	}

	/** Unregisters from the lobby and clears all durable storage via `deleteAll()`. */
	private async cleanupRoom(): Promise<void> {
		await this.ensureStateLoaded()
		if (this.state?.roomId && this.env.LOBBY_REGISTRY) {
			const registryId = this.env.LOBBY_REGISTRY.idFromName("global")
			const stub = this.env.LOBBY_REGISTRY.get(registryId)
			await stub.fetch(
				new Request("https://internal/unregister", {
					method: "POST",
					body: JSON.stringify({ roomId: this.state.roomId }),
				}),
			)
		}

		await this.ctx.storage.deleteAll()
	}

	/** Schedules the next alarm for turn timer, trade expiry, or idle deletion. */
	private async syncRoomAlarms(): Promise<void> {
		await syncRoomAlarms(this.ctx.storage, this.state, {
			hasActiveConnections: this.hasActiveConnections(),
		})
	}

	/** Writes the in-memory game state to durable storage. */
	private async persist() {
		if (this.state) {
			await this.ctx.storage.put("gameState", this.state)
		}
	}

	/**
	 * Returns in-memory game state, loading from durable storage when missing after hibernation.
	 * Absence in storage means the room was never initialized or was deleted.
	 */
	private async ensureStateLoaded(): Promise<GameState | null> {
		if (!this.state) await this.load()
		return this.state
	}

	/** Hydrates game state from storage and normalizes legacy field shapes. */
	private async load() {
		const raw = (await this.ctx.storage.get<GameState>("gameState")) ?? null
		this.state = raw ? this.ensureStateShape(raw) : null
		if (this.state) await this.syncRoomAlarms()
	}

	/** Posts disconnect, reconnect, or kick events to the player's `UserSessionDO`. */
	private async notifyUserSession(
		userId: string,
		type: "room_disconnected" | "room_reconnected" | "room_kicked",
		payload: { roomId: string; roomName?: string },
	) {
		if (!this.env.USER_SESSION) return
		const sessionId = this.env.USER_SESSION.idFromName(userId)
		const stub = this.env.USER_SESSION.get(sessionId)
		await stub.fetch(
			new Request("https://internal/notify", {
				method: "POST",
				body: JSON.stringify({ type, payload }),
			}),
		)
	}

	/** Registers or unregisters this room in the global lobby listing. */
	private async syncRegistry() {
		const state = await this.ensureStateLoaded()
		if (!state || !this.env.LOBBY_REGISTRY) return
		const registryId = this.env.LOBBY_REGISTRY.idFromName("global")
		const stub = this.env.LOBBY_REGISTRY.get(registryId)
		if (state.isPublic && state.phase === "lobby") {
			await stub.fetch(
				new Request("https://internal/register", {
					method: "POST",
					body: JSON.stringify({
						roomId: state.roomId,
						name: state.name,
						hostName: state.players.find(p => p.isHost)?.displayName ?? "",
						playerCount: state.players.length,
						maxPlayers: MAX_PLAYERS,
						settings: state.settings,
					}),
				}),
			)
		} else {
			await stub.fetch(
				new Request("https://internal/unregister", {
					method: "POST",
					body: JSON.stringify({ roomId: state.roomId }),
				}),
			)
		}
	}
}

export type { GamePublicState }
