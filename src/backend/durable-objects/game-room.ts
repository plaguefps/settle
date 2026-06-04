import type { CreateRoomParams, JoinRoomBody } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import { DurableObject, type Env } from "cloudflare:workers"
import { Effect, Option, Schema as S } from "effect"
import { shouldAdvertisePublicRoom } from "@/backend/durable-objects/public-room-list"
import {
	PlayerBannedFromRoomError,
	RoomFullError,
	RoomNotFoundError,
	RoomNotJoinableError,
} from "@/shared/errors/lobby"
import { toWireDomainError, type WireTaggedError } from "@/shared/errors/wire"
import { isBotUserId } from "@/shared/game/bots/bot-player"
import { BOT_ACTION_DELAY_MS } from "@/shared/game/bots/bot-timing"
import {
	botEndTurnDecision,
	pickNextBotAction,
	type BotDecision,
} from "@/shared/game/bots/choose-action"
import { prepareBotActionState } from "@/shared/game/bots/playing-blockers"
import { pickFallbackSetupAction } from "@/shared/game/bots/setup-strategy"
import { applyAction } from "@/shared/game/core/apply-action"
import { decodeKnownGameState, decodeStoredGameState } from "@/shared/game/core/decode-state"
import { appendLog } from "@/shared/game/core/game-log"
import { isLobbyBanned } from "@/shared/game/core/lobby-actions"
import {
	createInitialGameState,
	getCurrentPlayer,
	PLAYER_COLORS,
	toPlayerPrivateState,
	toPublicState,
} from "@/shared/game/core/state-types"
import { createEnvelope, parseGameAction, parseMessage } from "@/shared/game/protocol"
import { wsClose, wsSend, wsSendDomainError } from "@/shared/game/protocol/ws"
import { minTradeOfferExpiry, processExpiredTradeOffers } from "@/shared/game/trading/trade"
import { canAutoEndTurn } from "@/shared/game/turn-timer"
import {
	autoTurnAction,
	autoTurnActionPlayerId,
	getTurnTimerDeadline,
} from "@/shared/game/turn-timer"
import { MAX_PLAYERS } from "@/shared/game/types"

/** Room is deleted after this long with no active WebSocket connections. */
export const ROOM_IDLE_CLEANUP_MS = 60 * 60 * 1000

export const IDLE_SINCE_STORAGE_KEY = "idleSince:v1"

const SessionAttachmentSchema = S.Struct({
	userId: S.String,
	displayName: S.String,
	reconnectToken: S.String,
})

type SessionAttachment = typeof SessionAttachmentSchema.Type

const decodeSessionAttachment = S.decodeUnknownEffect(SessionAttachmentSchema)

/** Authoritative game room: RPC bootstrap, WebSockets, alarms, and lobby registry sync. */
export class GameRoomDO extends DurableObject<Env> {
	private state: GameState | null = null

	/** Restores persisted state and reconciles alarms before handling requests. */
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env)
		void this.ctx.blockConcurrencyWhile(() => this.initialize().pipe(Effect.runPromise))
	}

	/**
	 * Initializes this room's game state in lobby phase.
	 * Called via RPC after the stub is opened with `idFromName(params.roomId)`.
	 */
	async create(params: CreateRoomParams) {
		await this.createRoom(params).pipe(
			Effect.tapCause(cause => Effect.logError(cause)),
			Effect.runPromise,
		)
	}

	/** Adds a player to this room while it is still in lobby phase. */
	async join(params: JoinRoomBody) {
		await Effect.gen({ self: this }, function* () {
			yield* this.joinRoom(params.userId, params.displayName)
			this.persist()
			yield* this.syncRegistry()
		}).pipe(
			Effect.tapCause(cause => Effect.logError(cause)),
			Effect.runPromise,
		)
	}

	/** Returns viewer-specific public/private snapshots (HTTP bootstrap before WebSocket sync). */
	async getSnapshot(viewerUserId: string) {
		return Effect.gen({ self: this }, function* () {
			if (!this.state) {
				yield* new RoomNotFoundError({ roomId: this.ctx.id.name ?? "unknown" })
			}

			const state = this.state!
			if (!state.players.some(p => p.userId === viewerUserId)) {
				yield* new RoomNotFoundError({ roomId: state.roomId })
			}

			return {
				publicState: toPublicState(state, viewerUserId),
				privateState: toPlayerPrivateState(state, viewerUserId),
			}
		}).pipe(
			Effect.tapCause(cause => Effect.logError(cause)),
			Effect.runPromise,
		)
	}

	/** WebSocket upgrade for live play. */
	override async fetch(request: Request) {
		return this.handleFetch(request).pipe(Effect.runPromise)
	}

	/** Applies client actions, heartbeats, and rate limits; broadcasts resulting state. */
	override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
		return this.handleWebSocketMessage(ws, message).pipe(Effect.runPromise)
	}

	/**
	 * Marks a player disconnected when their last socket closes.
	 * Lobby seats are retained until `kick_player`; starts idle cleanup when the room is empty.
	 */
	override async webSocketClose(ws: WebSocket) {
		return this.handleWebSocketClose(ws).pipe(Effect.runPromise)
	}

	/** Fires on scheduled deadlines: idle room deletion, trade expiry, and turn-timer auto-actions. */
	override async alarm() {
		return this.handleAlarm().pipe(Effect.runPromise)
	}

	/** Loads storage, syncs alarms/registry, and runs any pending bot turns after restart. */
	private initialize() {
		return Effect.gen({ self: this }, function* () {
			yield* this.load()
			yield* this.syncRoomAlarms()
			yield* this.syncRegistry()
			if (!this.state) return
			const botMoved = yield* this.runBotTurns()
			if (!botMoved) return
			this.persist()
			if (!this.hasActiveConnections()) return
			yield* this.broadcastState()
			yield* this.broadcastPrivateStates()
		})
	}

	/** Creates lobby state for a new room. */
	private createRoom(params: CreateRoomParams) {
		if (this.state) return Effect.void
		return Effect.gen({ self: this }, function* () {
			const state = yield* createInitialGameState(
				params.roomId,
				params.name,
				params.hostId,
				params.hostName,
			)
			this.state = state
			this.persist()
			yield* this.syncRegistry()
			yield* this.markRoomIdleIfEmpty()
		})
	}

	/** Handles WebSocket upgrade. */
	private handleFetch(request: Request) {
		return Effect.gen({ self: this }, function* () {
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
			yield* this.clearRoomIdle()

			server.serializeAttachment({
				userId,
				displayName,
				reconnectToken,
			} satisfies SessionAttachment)

			yield* this.markPlayerConnected(userId)
			const botMoved = yield* this.runBotTurns()
			if (botMoved) {
				this.persist()
				yield* this.syncRegistry()
				yield* this.broadcastState()
				yield* this.broadcastPrivateStates()
			}

			yield* this.sendSessionState(server, userId)

			return new Response(null, { status: 101, webSocket: client })
		})
	}

	/** Applies a client action envelope and broadcasts updated state. */
	private handleWebSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
		return Effect.gen({ self: this }, function* () {
			const attachment = yield* this.sessionAttachment(ws)
			if (!attachment) return

			const text = typeof message === "string" ? message : new TextDecoder().decode(message)
			const envelope = parseMessage(text)
			if (!envelope || envelope.type !== "action") return

			if (envelope.name === "heartbeat") {
				yield* wsSend(ws, createEnvelope("event", "pong", {}, envelope.requestId))
				if (this.state) {
					const publicState = toPublicState(this.state, attachment.userId)
					yield* wsSend(ws, createEnvelope("event", "state", publicState))
					yield* this.sendPrivateState(ws, attachment.userId)
				}
				return
			}

			if (!this.state) return

			const action = yield* parseGameAction(envelope.name, envelope.payload, this.state.phase).pipe(
				Effect.tapCause(cause => Effect.logError(cause)),
				Effect.tapError(error => this.sendWsError(ws, error, envelope.requestId)),
				Effect.option,
			)
			if (Option.isNone(action)) return
			const parsedAction = action.value

			const nextState = yield* applyAction(this.state, parsedAction, attachment.userId).pipe(
				Effect.flatMap(decodeKnownGameState),
				Effect.tapCause(cause => Effect.logError(cause)),
				Effect.tapError(error => this.sendWsError(ws, error, envelope.requestId)),
				Effect.option,
			)
			if (Option.isNone(nextState)) return

			this.state = nextState.value
			yield* this.processTradeExpiries()
			yield* this.runBotTurns()
			this.persist()
			yield* this.syncRoomAlarms()
			yield* this.syncRegistry()
			yield* this.broadcastState()
			yield* this.broadcastPrivateStates()

			if (parsedAction.type === "kick_player" && this.state) {
				yield* this.closeSocketsForUser(parsedAction.playerId)
				yield* this.notifyUserSession(parsedAction.playerId, "room_kicked", {
					roomId: this.state.roomId,
				})
			}

			yield* wsSend(
				ws,
				createEnvelope("event", "ack", { action: envelope.name }, envelope.requestId),
			)
		})
	}

	/** Records disconnect and notifies the user session when the last socket closes. */
	private handleWebSocketClose(ws: WebSocket): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			if (!this.state) return
			let state = this.state

			const attachment = yield* this.sessionAttachment(ws)
			if (!attachment) return

			const { userId } = attachment

			if (yield* this.isUserConnected(userId, ws)) return
			if (state.disconnectedUserIds.includes(userId)) return

			state = appendLog(state, { kind: "player_disconnected", userId })
			state = {
				...state,
				disconnectedUserIds: [...state.disconnectedUserIds, userId],
			}

			this.state = state
			this.persist()
			yield* this.broadcastState()

			if (this.state.players.some(p => p.userId === userId)) {
				yield* this.notifyUserSession(userId, "room_disconnected", {
					roomId: this.state.roomId,
					roomName: this.state.name,
				})
			}

			yield* this.markRoomIdleIfEmpty()
		})
	}

	/** Runs idle cleanup, trade expiry, turn timers, and bot turns on alarm. */
	private handleAlarm(): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			const now = Date.now()
			if (yield* this.shouldCleanupRoom(now)) return
			if (!this.state) return

			let state = this.state
			let changed = false

			const tradeBefore = state.activeTradeOffers.length
			state = processExpiredTradeOffers(state, now)
			if (state.activeTradeOffers.length !== tradeBefore) {
				changed = true
			}
			this.state = state

			const turnDeadline = getTurnTimerDeadline(state)
			if (turnDeadline != null && turnDeadline <= now) {
				for (let step = 0; step < 12; step++) {
					const deadline = getTurnTimerDeadline(state)
					if (!deadline || deadline > now) break

					const action = autoTurnAction(state)
					if (!action) break

					const playerId = autoTurnActionPlayerId(state, action)
					if (!playerId) break

					const applied = yield* applyAction(state, action, playerId).pipe(
						Effect.flatMap(decodeKnownGameState),
						Effect.option,
					)
					if (Option.isNone(applied)) break

					state = applied.value
					this.state = state
					changed = true
				}
			}

			if (changed) {
				this.persist()
				yield* this.syncRegistry()
				yield* this.broadcastState()
				yield* this.broadcastPrivateStates()
			}

			const botChanged = yield* this.runBotTurns()
			if (botChanged) {
				this.persist()
				yield* this.syncRegistry()
				yield* this.broadcastState()
				yield* this.broadcastPrivateStates()
			}

			yield* this.syncRoomAlarms()
		})
	}

	/** Applies one bot decision: mutate state, persist, and broadcast when connected. */
	private commitBotStep(decision: BotDecision): Effect.Effect<boolean> {
		return Effect.gen({ self: this }, function* () {
			if (!this.state) return false

			let applied = yield* applyAction(this.state, decision.action, decision.playerId).pipe(
				Effect.flatMap(decodeKnownGameState),
				Effect.option,
			)

			if (Option.isNone(applied) && this.state.phase === "setup") {
				const fallback = pickFallbackSetupAction(this.state, decision.playerId)
				if (fallback) {
					applied = yield* applyAction(this.state, fallback, decision.playerId).pipe(
						Effect.flatMap(decodeKnownGameState),
						Effect.option,
					)
				}
			}

			if (Option.isNone(applied)) return false

			this.state = applied.value
			yield* this.processTradeExpiries()
			this.persist()
			if (this.hasActiveConnections()) {
				yield* this.broadcastState()
				yield* this.broadcastPrivateStates()
			}
			return true
		})
	}

	/** Applies bot actions until no bot needs to act. */
	private runBotTurns(maxSteps = 64): Effect.Effect<boolean> {
		return Effect.gen({ self: this }, function* () {
			if (!this.state) return false
			this.state = prepareBotActionState(this.state)
			let changed = false
			let actionsOnCurrentTurn = 0
			let turnPlayerId: string | null = null

			for (let step = 0; step < maxSteps; step++) {
				if (step > 0) {
					yield* Effect.sleep(BOT_ACTION_DELAY_MS)
				}

				let decision = yield* pickNextBotAction(this.state)
				if (!decision) decision = botEndTurnDecision(this.state)
				if (!decision) break

				const actingPlayer = getCurrentPlayer(this.state)?.userId ?? decision.playerId
				if (actingPlayer !== turnPlayerId) {
					turnPlayerId = actingPlayer
					actionsOnCurrentTurn = 0
				}
				actionsOnCurrentTurn++

				let applied = yield* this.commitBotStep(decision)
				if (!applied) {
					const fallback = botEndTurnDecision(this.state)
					applied = fallback ? yield* this.commitBotStep(fallback) : false
					if (!applied) break
				}
				changed = true

				if (this.state.phase === "playing" && decision.action.type === "end_turn") {
					actionsOnCurrentTurn = 0
				}

				const stillBotTurn =
					this.state.phase === "playing" &&
					isBotUserId(getCurrentPlayer(this.state)?.userId ?? "") &&
					canAutoEndTurn(this.state)

				if (stillBotTurn && actionsOnCurrentTurn >= 10) {
					const forced = botEndTurnDecision(this.state)
					if (forced) yield* this.commitBotStep(forced)
					break
				}
			}

			const trailingEnd = botEndTurnDecision(this.state)
			if (trailingEnd) {
				const ended = yield* this.commitBotStep(trailingEnd)
				if (ended) changed = true
			}

			if (changed) {
				yield* this.syncRoomAlarms()
			}
			return changed
		})
	}

	/** Returns whether `userId` still has another open socket (optionally ignoring `except`). */
	private isUserConnected(userId: string, except?: WebSocket): Effect.Effect<boolean> {
		return Effect.gen({ self: this }, function* () {
			for (const ws of this.ctx.getWebSockets()) {
				if (ws === except) continue
				const attachment = yield* this.sessionAttachment(ws)
				if (attachment?.userId === userId) return true
			}
			return false
		})
	}

	/** Parses and validates the session stored on a game-room WebSocket. */
	private sessionAttachment(ws: WebSocket): Effect.Effect<SessionAttachment | null> {
		return decodeSessionAttachment(ws.deserializeAttachment()).pipe(
			Effect.option,
			Effect.map(Option.getOrNull),
		)
	}

	/** Clears disconnected status and notifies the user's session DO on reconnect. */
	private markPlayerConnected(userId: string): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			if (!this.state) return
			let state = this.state

			const wasDisconnected = state.disconnectedUserIds.includes(userId)
			if (!wasDisconnected) return
			state = appendLog(state, { kind: "player_reconnected", userId })
			state = {
				...state,
				disconnectedUserIds: state.disconnectedUserIds.filter(id => id !== userId),
			}

			this.state = state
			this.persist()
			yield* this.notifyUserSession(userId, "room_reconnected", { roomId: this.state.roomId })
			yield* this.broadcastState()
			yield* this.broadcastPrivateStates()
		})
	}

	/** Sends viewer-specific public and private state to one socket. */
	private sendSessionState(ws: WebSocket, userId: string) {
		return Effect.gen({ self: this }, function* () {
			if (!this.state) return
			const publicState = toPublicState(this.state, userId)
			yield* wsSend(ws, createEnvelope("event", "state", publicState))
			yield* this.sendPrivateState(ws, userId)
		})
	}

	/** Closes every socket owned by `userId`. */
	private closeSocketsForUser(userId: string): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			for (const ws of this.ctx.getWebSockets()) {
				const attachment = yield* this.sessionAttachment(ws)
				if (attachment?.userId === userId) {
					yield* wsClose(ws, 1008, "Kicked from room")
				}
			}
		})
	}

	/** Removes expired trade offers and reschedules alarms when any were dropped. */
	private processTradeExpiries() {
		return Effect.gen({ self: this }, function* () {
			if (!this.state) return
			let state = this.state

			const before = state.activeTradeOffers.length
			state = processExpiredTradeOffers(state, Date.now())

			this.state = state
			if (this.state.activeTradeOffers.length !== before) {
				this.persist()
			}
			yield* this.syncRoomAlarms()
		})
	}

	/** Adds a player in lobby phase, or no-ops if they are already seated. */
	private joinRoom(userId: string, displayName: string) {
		return Effect.gen({ self: this }, function* () {
			if (!this.state) {
				yield* new RoomNotFoundError({ roomId: this.ctx.id.name ?? "unknown" })
			}

			const state = this.state!

			if (isLobbyBanned(state, userId)) {
				yield* new PlayerBannedFromRoomError({ roomId: state.roomId })
			}

			if (state.players.some(p => p.userId === userId)) {
				return
			}

			if (state.players.length >= MAX_PLAYERS) {
				yield* new RoomFullError({ roomId: state.roomId, maxPlayers: MAX_PLAYERS })
			}

			if (state.phase !== "lobby") {
				yield* new RoomNotJoinableError({
					roomId: state.roomId,
					playerId: userId,
					roomName: state.name,
					phase: state.phase,
				})
			}

			const color = PLAYER_COLORS[state.players.length] ?? "#888"
			this.state = {
				...state,
				players: [...state.players, { userId, displayName, isHost: false, ready: false, color }],
			}
		})
	}

	/** Pushes a viewer-specific public state envelope to every connected socket. */
	private broadcastState() {
		return Effect.gen({ self: this }, function* () {
			if (!this.state) return
			for (const ws of this.ctx.getWebSockets()) {
				const attachment = yield* this.sessionAttachment(ws)
				const viewerUserId = attachment?.userId
				const publicState = toPublicState(this.state, viewerUserId)
				yield* wsSend(ws, createEnvelope("event", "state", publicState))
			}
		})
	}

	/** Sends hidden VP and hand data to a single client. */
	private sendPrivateState(ws: WebSocket, userId: string) {
		if (!this.state) return Effect.void
		const privateState = toPlayerPrivateState(this.state, userId)
		if (!privateState) return Effect.void
		return wsSend(ws, createEnvelope("event", "private", privateState))
	}

	/** Refreshes per-player private state on all open sockets. */
	private broadcastPrivateStates() {
		return Effect.gen({ self: this }, function* () {
			for (const ws of this.ctx.getWebSockets()) {
				const attachment = yield* this.sessionAttachment(ws)
				if (attachment) {
					yield* this.sendPrivateState(ws, attachment.userId)
				}
			}
		})
	}

	/** Sends a domain error envelope tied to the originating action request. */
	private sendWsError<E extends WireTaggedError>(ws: WebSocket, error: E, requestId?: string) {
		return wsSendDomainError(ws, toWireDomainError(error), requestId)
	}

	/** True when at least one WebSocket is accepted on this object. */
	private hasActiveConnections(): boolean {
		return this.ctx.getWebSockets().length > 0
	}

	/** Cancels the idle-since marker when a client connects. */
	private clearRoomIdle() {
		return Effect.gen({ self: this }, function* () {
			yield* Effect.promise(() => this.ctx.storage.delete(IDLE_SINCE_STORAGE_KEY))
			yield* this.syncRoomAlarms()
		})
	}

	/** Records when the room became connectionless and schedules idle cleanup. */
	private markRoomIdleIfEmpty() {
		return Effect.gen({ self: this }, function* () {
			if (this.hasActiveConnections() || !this.state) return
			const existing = yield* Effect.promise(() =>
				this.ctx.storage.get<number>(IDLE_SINCE_STORAGE_KEY),
			)
			if (existing == null) {
				yield* Effect.promise(() => this.ctx.storage.put(IDLE_SINCE_STORAGE_KEY, Date.now()))
			}
			yield* this.syncRoomAlarms()
		})
	}

	/**
	 * Deletes the room when it has been empty for {@link ROOM_IDLE_CLEANUP_MS}.
	 * @returns `true` if cleanup ran and alarm handling should stop.
	 */
	private shouldCleanupRoom(now: number) {
		return Effect.gen({ self: this }, function* () {
			if (this.hasActiveConnections()) return false

			const idleSince = yield* Effect.promise(() =>
				this.ctx.storage.get<number>(IDLE_SINCE_STORAGE_KEY),
			)
			if (idleSince == null) return false
			if (now < idleSince + ROOM_IDLE_CLEANUP_MS) return false

			yield* this.cleanupRoom()
			return true
		})
	}

	/** Unregisters from the lobby and clears all durable storage via `deleteAll()`. */
	private cleanupRoom() {
		return Effect.gen({ self: this }, function* () {
			if (this.state?.roomId && this.env.LOBBY_REGISTRY) {
				const registryId = this.env.LOBBY_REGISTRY.idFromName("global")
				const stub = this.env.LOBBY_REGISTRY.get(registryId)
				yield* Effect.promise(() => stub.unregister({ roomId: this.state!.roomId }))
			}

			void this.ctx.storage.deleteAll()
		})
	}

	/** Schedules the next alarm for turn timer, trade expiry, or idle deletion. */
	private syncRoomAlarms() {
		return Effect.gen({ self: this }, function* () {
			const deadlines: number[] = []
			const state = this.state
			if (state) {
				const turnDeadline = getTurnTimerDeadline(state)
				if (turnDeadline != null) deadlines.push(turnDeadline)
				const tradeDeadline = minTradeOfferExpiry(state)
				if (tradeDeadline != null) deadlines.push(tradeDeadline)
			}
			if (!this.hasActiveConnections() && state) {
				const idleSince = yield* Effect.promise(() =>
					this.ctx.storage.get<number>(IDLE_SINCE_STORAGE_KEY),
				)
				if (idleSince != null) {
					deadlines.push(idleSince + ROOM_IDLE_CLEANUP_MS)
				}
			}
			if (deadlines.length === 0) {
				void this.ctx.storage.deleteAlarm()
				return
			}
			void this.ctx.storage.setAlarm(Math.min(...deadlines))
		})
	}

	/** Writes the in-memory game state to durable storage (coalesced; do not await). */
	private persist() {
		if (!this.state) return
		void this.ctx.storage.put("gameState", this.state)
	}

	/** Hydrates game state from storage via {@link decodeStoredGameState}. */
	private load() {
		return Effect.gen({ self: this }, function* () {
			const raw = yield* Effect.promise(() => this.ctx.storage.get<unknown>("gameState"))
			this.state = raw ? yield* decodeStoredGameState(raw) : null
			if (this.state) {
				yield* this.syncRoomAlarms()
			}
		})
	}

	/** Posts disconnect, reconnect, or kick events to the player's `UserSessionDO`. */
	private notifyUserSession(
		userId: string,
		type: "room_disconnected" | "room_reconnected" | "room_kicked",
		payload: { roomId: string; roomName?: string },
	) {
		if (isBotUserId(userId)) return Effect.void
		if (!this.env.USER_SESSION) return Effect.void

		const sessionId = this.env.USER_SESSION.idFromName(userId)
		const stub = this.env.USER_SESSION.get(sessionId)

		return Effect.promise(() => {
			switch (type) {
				case "room_disconnected":
					return stub.notify({
						type: "room_disconnected",
						payload: {
							roomId: payload.roomId,
							roomName: payload.roomName ?? "",
						},
					})
				case "room_reconnected":
					return stub.notify({
						type: "room_reconnected",
						payload: { roomId: payload.roomId },
					})
				case "room_kicked":
					return stub.notify({
						type: "room_kicked",
						payload: { roomId: payload.roomId },
					})
			}
		})
	}

	/** Registers or unregisters this room in the global lobby listing. */
	private syncRegistry() {
		return Effect.gen({ self: this }, function* () {
			if (!this.state || !this.env.LOBBY_REGISTRY) return

			const registryId = this.env.LOBBY_REGISTRY.idFromName("global")
			const stub = this.env.LOBBY_REGISTRY.get(registryId)
			const shouldAdvertise = shouldAdvertisePublicRoom({
				isPublic: this.state.isPublic,
				phase: this.state.phase,
				playerCount: this.state.players.length,
			})

			if (shouldAdvertise) {
				yield* Effect.promise(() =>
					stub.register({
						roomId: this.state!.roomId,
						name: this.state!.name,
						hostName: this.state!.players.find(p => p.isHost)?.displayName ?? "",
						playerCount: this.state!.players.length,
						maxPlayers: MAX_PLAYERS,
						settings: this.state!.settings,
					}),
				)
			} else {
				yield* Effect.promise(() => stub.unregister({ roomId: this.state!.roomId }))
			}
		})
	}
}
