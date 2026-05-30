import type { AppError } from "@/errors"
import type { CreateRoomParams, GamePublicState, JoinRoomBody } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import type { SerializedResult } from "better-result"
import { Result } from "better-result"
import { DurableObject, type Env } from "cloudflare:workers"
import { shouldAdvertisePublicRoom } from "@/durable-objects/public-room-list"
import {
	IDLE_SINCE_STORAGE_KEY,
	ROOM_IDLE_CLEANUP_MS,
	syncRoomAlarms,
} from "@/durable-objects/sync-turn-alarm"
import {
	playerBannedFromRoomError,
	roomFullError,
	roomNotFoundError,
	roomNotJoinableError,
	type InvalidSettingsError,
	type PlayerBannedFromRoomError,
	type RoomFullError,
	type RoomNotFoundError,
	type RoomNotJoinableError,
} from "@/errors/lobby"
import { RateLimitError } from "@/errors/room"
import { isBotUserId } from "@/game/bots/bot-player"
import { delayMs } from "@/game/bots/bot-timing"
import { pickNextBotAction } from "@/game/bots/choose-action"
import { pickFallbackSetupAction } from "@/game/bots/setup-strategy"
import { createEnvelope, parseGameAction, parseMessage } from "@/game/protocol/messages"
import { hasOutgoingTradeOffer } from "@/game/rules/trade"
import {
	initialBankStock,
	processExpiredTradeOffers,
	TRADE_OFFER_TIMEOUT_MS,
} from "@/game/rules/trade"
import { applyAction } from "@/game/state/apply-action"
import { appendLog } from "@/game/state/game-log"
import { isLobbyBanned } from "@/game/state/lobby-actions"
import {
	createInitialGameState,
	getCurrentPlayer,
	PLAYER_COLORS,
	toPlayerPrivateState,
	toPublicState,
} from "@/game/state/types"
import { canAutoEndTurn } from "@/game/turn-timer"
import { autoTurnAction, autoTurnActionPlayerId, getTurnTimerDeadline } from "@/game/turn-timer"
import { MAX_PLAYERS } from "@/game/types"

type SessionAttachment = {
	userId: string
	displayName: string
	reconnectToken: string
}

const RATE_LIMIT_MS = 100

/** Authoritative game room: RPC bootstrap, WebSockets, alarms, and lobby registry sync. */
export class GameRoomDO extends DurableObject<Env> {
	private state: GameState | null = null
	private lastActionAt = new Map<string, number>()

	/** Restores persisted state and reconciles alarms before handling requests. */
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		void this.ctx.blockConcurrencyWhile(async () => {
			await this.load()
			await this.syncRoomAlarms()
			await this.syncRegistry()
			if (this.state) {
				const botMoved = await this.runBotTurns()
				if (botMoved) {
					await this.persist()
					if (this.hasActiveConnections()) {
						this.broadcastState()
						this.broadcastPrivateStates()
					}
				}
			}
		})
	}

	/**
	 * Initializes this room's game state in lobby phase.
	 * Called via RPC after the stub is opened with `idFromName(params.roomId)`.
	 */
	async create(params: CreateRoomParams): Promise<SerializedResult<void, InvalidSettingsError>> {
		if (this.state) return Result.serialize(Result.ok(undefined))

		const initial = createInitialGameState(
			params.roomId,
			params.name,
			params.hostId,
			params.hostName,
			{},
		)
		if (Result.isError(initial)) return Result.serialize(Result.err(initial.error))
		this.state = initial.value
		await this.persist()
		await this.syncRegistry()
		await this.markRoomIdleIfEmpty()
		return Result.serialize(Result.ok(undefined))
	}

	/**
	 * Adds a player to this room while it is still in lobby phase.
	 * Returns `SerializedResult` errors when the room does not exist, is full, or has already started.
	 */
	async join(
		params: JoinRoomBody,
	): Promise<
		SerializedResult<
			void,
			RoomFullError | RoomNotFoundError | RoomNotJoinableError | PlayerBannedFromRoomError
		>
	> {
		const result = this.joinRoom(params.userId, params.displayName)
		if (Result.isError(result)) return Result.serialize(Result.err(result.error))
		await this.persist()
		await this.syncRegistry()
		return Result.serialize(Result.ok(undefined))
	}

	/** WebSocket upgrade for live play. */
	async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url)

		if (request.headers.get("Upgrade") !== "websocket") {
			return new Response("Expected WebSocket", { status: 426 })
		}

		if (!this.state) {
			return new Response("Room not found", { status: 404 })
		}

		const userId = url.searchParams.get("userId") ?? ""
		const displayName = url.searchParams.get("displayName") ?? "Player"
		const reconnectToken = url.searchParams.get("token") ?? crypto.randomUUID()

		if (isBotUserId(userId)) {
			return new Response("Bots cannot connect via WebSocket", { status: 403 })
		}

		if (!this.state.players.some(p => p.userId === userId)) {
			return new Response("Not a member of this room", { status: 403 })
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
		const botMoved = await this.runBotTurns()
		if (botMoved) {
			await this.persist()
			await this.syncRegistry()
		}
		this.broadcastState()
		this.broadcastPrivateStates()
		this.sendPrivateState(server, userId)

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
			this.sendError(ws, new RateLimitError({ message: "Too many actions" }), envelope.requestId)
			return
		}
		this.lastActionAt.set(attachment.userId, now)

		if (envelope.name === "heartbeat") {
			ws.send(JSON.stringify(createEnvelope("event", "pong", {}, envelope.requestId)))
			return
		}

		if (!this.state) return

		const parsed = parseGameAction(envelope.name, envelope.payload, this.state.phase)
		if (Result.isError(parsed)) {
			this.sendError(ws, parsed.error, envelope.requestId)
			return
		}

		const result = applyAction(this.state, parsed.value, attachment.userId)
		if (Result.isError(result)) {
			this.sendError(ws, result.error, envelope.requestId)
			return
		}

		this.state = this.ensureStateShape(result.value)
		await this.processTradeExpiries()
		await this.runBotTurns()
		await this.persist()
		await this.syncRoomAlarms()
		await this.syncRegistry()
		this.broadcastState()
		this.broadcastPrivateStates()

		if (parsed.value.type === "kick_player" && this.state) {
			this.closeSocketsForUser(parsed.value.playerId)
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
		if (!this.state) return

		const attachment = ws.deserializeAttachment() as SessionAttachment | null
		const userId = attachment?.userId
		if (!userId) return

		if (this.isUserConnected(userId, ws)) return

		if (this.state.disconnectedUserIds.includes(userId)) return

		this.state = appendLog(this.state, { kind: "player_disconnected", userId })
		this.state = {
			...this.state,
			disconnectedUserIds: [...this.state.disconnectedUserIds, userId],
		}
		await this.persist()
		this.broadcastState()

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
		if (!this.state) return
		let changed = false

		const tradeBefore = this.state.activeTradeOffers.length
		this.state = processExpiredTradeOffers(this.state, now)
		if (this.state.activeTradeOffers.length !== tradeBefore) {
			changed = true
		}

		const turnDeadline = getTurnTimerDeadline(this.state)
		if (turnDeadline != null && turnDeadline <= now) {
			for (let step = 0; step < 12; step++) {
				const deadline = getTurnTimerDeadline(this.state)
				if (!deadline || deadline > now) break

				const action = autoTurnAction(this.state)
				if (!action) break

				const playerId = autoTurnActionPlayerId(this.state, action)
				if (!playerId) break

				const result = applyAction(this.state, action, playerId)
				if (Result.isError(result)) break

				this.state = this.ensureStateShape(result.value)
				changed = true
			}
		}

		if (changed) {
			await this.persist()
			await this.syncRegistry()
			this.broadcastState()
			this.broadcastPrivateStates()
		}

		const botChanged = await this.runBotTurns()
		if (botChanged) {
			await this.persist()
			await this.syncRegistry()
			this.broadcastState()
			this.broadcastPrivateStates()
		}

		await this.syncRoomAlarms()
	}

	/** Applies one bot decision: mutate state, persist, and broadcast when connected. */
	private async commitBotStep(
		decision: NonNullable<ReturnType<typeof pickNextBotAction>>,
	): Promise<boolean> {
		if (!this.state) return false

		let result = applyAction(this.state, decision.action, decision.playerId)
		if (Result.isError(result) && this.state.phase === "setup") {
			const fallback = pickFallbackSetupAction(this.state, decision.playerId)
			if (fallback) {
				result = applyAction(this.state, fallback, decision.playerId)
			}
		}
		if (Result.isError(result)) return false

		this.state = this.ensureStateShape(result.value)
		await this.processTradeExpiries()

		await this.persist()
		if (this.hasActiveConnections()) {
			this.broadcastState()
			this.broadcastPrivateStates()
		}
		return true
	}

	/** Applies bot actions until no bot needs to act. */
	private async runBotTurns(maxSteps = 64): Promise<boolean> {
		if (!this.state) return false
		let changed = false
		let actionsOnCurrentTurn = 0
		let turnPlayerId: string | null = null

		for (let step = 0; step < maxSteps; step++) {
			if (step > 0) {
				await delayMs()
			}

			const decision = pickNextBotAction(this.state)
			if (!decision) break

			const actingPlayer = getCurrentPlayer(this.state)?.userId ?? decision.playerId
			if (actingPlayer !== turnPlayerId) {
				turnPlayerId = actingPlayer
				actionsOnCurrentTurn = 0
			}
			actionsOnCurrentTurn++

			const applied = await this.commitBotStep(decision)
			if (!applied) break
			changed = true

			if (this.state.phase === "playing" && decision.action.type === "end_turn") {
				actionsOnCurrentTurn = 0
			}

			const stillBotTurn =
				this.state.phase === "playing" &&
				isBotUserId(getCurrentPlayer(this.state)?.userId ?? "") &&
				canAutoEndTurn(this.state)

			if (stillBotTurn && actionsOnCurrentTurn >= 10) {
				const current = getCurrentPlayer(this.state)!
				if (!hasOutgoingTradeOffer(this.state, current.userId)) {
					await this.commitBotStep({ action: { type: "end_turn" }, playerId: current.userId })
				}
				break
			}
		}

		if (changed) {
			await this.syncRoomAlarms()
		}
		return changed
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
		if (!this.state) return
		const wasDisconnected = this.state.disconnectedUserIds.includes(userId)
		if (!wasDisconnected) return
		this.state = appendLog(this.state, { kind: "player_reconnected", userId })
		this.state = {
			...this.state,
			disconnectedUserIds: this.state.disconnectedUserIds.filter(id => id !== userId),
		}
		await this.persist()
		await this.notifyUserSession(userId, "room_reconnected", { roomId: this.state.roomId })
	}

	/** Fills defaults for fields added after older persisted snapshots. */
	private closeSocketsForUser(userId: string): void {
		for (const ws of this.ctx.getWebSockets()) {
			const attachment = ws.deserializeAttachment() as SessionAttachment | null
			if (attachment?.userId === userId) {
				Result.try(() => ws.close(1008, "Kicked from room"))
			}
		}
	}

	private ensureStateShape(state: GameState): GameState {
		return {
			...state,
			disconnectedUserIds: state.disconnectedUserIds ?? [],
			bannedUserIds: state.bannedUserIds ?? [],
			bankStock: state.bankStock ?? initialBankStock(),
			activeTradeOffers: state.activeTradeOffers.map(o => ({
				...o,
				offerAny: o.offerAny ?? false,
				requestAny: o.requestAny ?? false,
				createdAt: o.createdAt ?? Date.now(),
				expiresAt: o.expiresAt ?? Date.now() + TRADE_OFFER_TIMEOUT_MS,
				declinedBy: o.declinedBy ?? [],
				acceptorGiveByPlayerId: o.acceptorGiveByPlayerId ?? {},
				acceptedPlayerIds: o.acceptedPlayerIds ?? Object.keys(o.acceptorGiveByPlayerId ?? {}),
			})),
		}
	}

	/** Removes expired trade offers and reschedules alarms when any were dropped. */
	private async processTradeExpiries() {
		if (!this.state) return
		const before = this.state.activeTradeOffers.length
		this.state = processExpiredTradeOffers(this.state, Date.now())
		if (this.state.activeTradeOffers.length !== before) {
			await this.persist()
		}
		await this.syncRoomAlarms()
	}

	/** Adds a player in lobby phase, or no-ops if they are already seated. */
	private joinRoom(
		userId: string,
		displayName: string,
	): Result<
		void,
		RoomFullError | RoomNotFoundError | RoomNotJoinableError | PlayerBannedFromRoomError
	> {
		if (!this.state) {
			return Result.err(roomNotFoundError(this.ctx.id.name ?? "unknown"))
		}
		if (isLobbyBanned(this.state, userId)) {
			return Result.err(playerBannedFromRoomError(this.state.roomId))
		}
		if (this.state.players.some(p => p.userId === userId)) {
			return Result.ok(undefined)
		}
		if (this.state.players.length >= MAX_PLAYERS) {
			return Result.err(roomFullError(this.state.roomId, MAX_PLAYERS))
		}
		if (this.state.phase !== "lobby") {
			return Result.err(roomNotJoinableError(this.state.roomId, this.state.phase))
		}
		const color = PLAYER_COLORS[this.state.players.length] ?? "#888"
		this.state = {
			...this.state,
			players: [...this.state.players, { userId, displayName, isHost: false, ready: false, color }],
		}
		return Result.ok(undefined)
	}

	/** Pushes a viewer-specific public state envelope to every connected socket. */
	private broadcastState() {
		if (!this.state) return
		for (const ws of this.ctx.getWebSockets()) {
			const attachment = ws.deserializeAttachment() as SessionAttachment | null
			const viewerUserId = attachment?.userId
			const publicState = toPublicState(this.state, viewerUserId)
			const msg = JSON.stringify(createEnvelope("event", "state", publicState))
			Result.try(() => ws.send(msg))
		}
	}

	/** Sends hidden VP and hand data to a single client. */
	private sendPrivateState(ws: WebSocket, userId: string) {
		if (!this.state) return
		const privateState = toPlayerPrivateState(this.state, userId)
		if (!privateState) return
		ws.send(JSON.stringify(createEnvelope("event", "private", privateState)))
	}

	/** Refreshes per-player private state on all open sockets. */
	private broadcastPrivateStates() {
		for (const ws of this.ctx.getWebSockets()) {
			const attachment = ws.deserializeAttachment() as SessionAttachment | null
			if (attachment?.userId) {
				this.sendPrivateState(ws, attachment.userId)
			}
		}
	}

	/** Sends a domain error envelope tied to the originating action request. */
	private sendError(ws: WebSocket, error: AppError, requestId?: string) {
		const wire = Result.serialize(Result.err(error))
		if (wire.status !== "error") return
		ws.send(JSON.stringify(createEnvelope("error", "domain", wire.error, requestId)))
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
		if (this.hasActiveConnections() || !this.state) return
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
		if (this.state?.roomId && this.env.LOBBY_REGISTRY) {
			const registryId = this.env.LOBBY_REGISTRY.idFromName("global")
			const stub = this.env.LOBBY_REGISTRY.get(registryId)
			await stub.unregister({ roomId: this.state.roomId })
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
		if (isBotUserId(userId)) return
		if (!this.env.USER_SESSION) return
		const sessionId = this.env.USER_SESSION.idFromName(userId)
		const stub = this.env.USER_SESSION.get(sessionId)
		switch (type) {
			case "room_disconnected":
				await stub.notify({
					type: "room_disconnected",
					payload: {
						roomId: payload.roomId,
						roomName: payload.roomName ?? "",
					},
				})
				break
			case "room_reconnected":
				await stub.notify({
					type: "room_reconnected",
					payload: { roomId: payload.roomId },
				})
				break
			case "room_kicked":
				await stub.notify({
					type: "room_kicked",
					payload: { roomId: payload.roomId },
				})
				break
		}
	}

	/** Registers or unregisters this room in the global lobby listing. */
	private async syncRegistry() {
		if (!this.state || !this.env.LOBBY_REGISTRY) return
		const registryId = this.env.LOBBY_REGISTRY.idFromName("global")
		const stub = this.env.LOBBY_REGISTRY.get(registryId)
		const shouldAdvertise = shouldAdvertisePublicRoom({
			isPublic: this.state.isPublic,
			phase: this.state.phase,
			playerCount: this.state.players.length,
		})
		if (shouldAdvertise) {
			await stub.register({
				roomId: this.state.roomId,
				name: this.state.name,
				hostName: this.state.players.find(p => p.isHost)?.displayName ?? "",
				playerCount: this.state.players.length,
				maxPlayers: MAX_PLAYERS,
				settings: this.state.settings,
			})
		} else {
			await stub.unregister({ roomId: this.state.roomId })
		}
	}
}

export type { GamePublicState }
