import type { CreateRoomParams, GameAction, JoinRoomBody } from "@/shared/game/protocol"
import type { GamePublicState, GameState } from "@/shared/game/protocol/state/game"
import type { GamePhase } from "@/shared/game/types"
import {
	Agent,
	callable,
	getAgentByName,
	getCurrentAgent,
	type Connection,
	type ConnectionContext,
} from "agents"
import { Effect, Option, Schema } from "effect"
import { decodeGameRoomConnectQuery } from "@/backend/durable-objects/game-room-connect-query"
import {
	publishFromAuthoritativeState,
	syncPrivateStatesForConnections,
} from "@/backend/durable-objects/game-room-sync"
import {
	shouldClearPendingReconnectOnPhaseCommit,
	shouldOfferPendingReconnectOnDisconnect,
} from "@/backend/durable-objects/pending-reconnect"
import {
	lobbyRegistryAdvertisementKey,
	shouldAdvertisePublicRoom,
} from "@/backend/durable-objects/public-room-list"
import { resolveReconnectSession } from "@/backend/durable-objects/reconnect-session"
import { InvalidActionError } from "@/shared/errors/game"
import {
	PlayerBannedFromRoomError,
	RoomFullError,
	RoomNotFoundError,
	RoomNotJoinableError,
} from "@/shared/errors/lobby"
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
import { handleLobbyLeave, isLobbyBanned } from "@/shared/game/core/lobby-actions"
import {
	createInitialGameState,
	getCurrentPlayer,
	PLAYER_COLORS,
	toPlayerPrivateState,
	toPublicState,
} from "@/shared/game/core/state-types"
import { createEnvelope, type NotifyBody, parseGameAction } from "@/shared/game/protocol"
import { connClose, connSend } from "@/shared/game/protocol/ws"
import { minTradeOfferExpiry, processExpiredTradeOffers } from "@/shared/game/trading/trade"
import { canAutoEndTurn } from "@/shared/game/turn-timer"
import {
	autoTurnAction,
	autoTurnActionPlayerId,
	getTurnTimerDeadline,
} from "@/shared/game/turn-timer"
import { MAX_PLAYERS } from "@/shared/game/types"
import {
	LobbyRpcErrorSchema,
	NoActiveSessionError,
	PlayActionErrorSchema,
	runAgentRpcPromise,
	ViewerSnapshotSchema,
	type LobbyVoidRpcWire,
	type PlayActionRpcWire,
	type ViewerSnapshotRpcWire,
} from "@/shared/rpc"
import { asRoomId, type ReconnectToken, type UserId } from "@/shared/types/ids"

/** Room is deleted after this long with no active WebSocket connections. */
export const ROOM_IDLE_CLEANUP_MS = 60 * 60 * 1000

export const IDLE_SINCE_STORAGE_KEY = "idleSince:v1"

type SessionConnectionState = {
	userId: UserId
	displayName: string
	reconnectToken: ReconnectToken
}

/** Authoritative game room agent: RPC bootstrap, WebSockets, alarms, lobby registry sync. */
export class GameRoom extends Agent<Env, GamePublicState | null> {
	override initialState: GamePublicState | null = null

	private gameState: GameState | null = null

	private lastCommittedPhase: GamePhase | undefined = undefined

	/** Last LobbyRegistry advertisement fingerprint successfully synced from this isolate. */
	private lastLobbyRegistryKey: string | null = null

	override shouldConnectionBeReadonly(_connection: Connection, _ctx: ConnectionContext) {
		return true
	}

	override async onStart() {
		await this.initialize().pipe(Effect.runPromise)
	}

	/**
	 * Server Method: Initializes this room's game state in lobby phase.
	 * Called via RPC after the stub is opened with `idFromName(params.roomId)`.
	 */
	async create(params: CreateRoomParams): Promise<LobbyVoidRpcWire> {
		return runAgentRpcPromise(
			Schema.Void,
			LobbyRpcErrorSchema,
			this.createRoom(params).pipe(Effect.tapCause(cause => Effect.logError(cause))),
		)
	}

	/** Server Method: Adds a player to this room while it is still in lobby phase. */
	async join(params: JoinRoomBody): Promise<LobbyVoidRpcWire> {
		return runAgentRpcPromise(
			Schema.Void,
			LobbyRpcErrorSchema,
			Effect.gen({ self: this }, function* () {
				yield* this.joinRoom(params.userId, params.displayName, params.image ?? null)
				yield* this.commitAndBroadcast({ registry: true })
			}).pipe(Effect.tapCause(cause => Effect.logError(cause))),
		)
	}

	/** Server Method: Returns viewer-specific public/private snapshots (HTTP bootstrap before WebSocket sync). */
	async getSnapshot(viewerUserId: UserId): Promise<ViewerSnapshotRpcWire> {
		return runAgentRpcPromise(
			ViewerSnapshotSchema,
			LobbyRpcErrorSchema,
			Effect.gen({ self: this }, function* () {
				if (!this.gameState) {
					return yield* new RoomNotFoundError({ roomId: asRoomId(this.ctx.id.name ?? "unknown") })
				}

				if (!this.gameState.players.some(p => p.userId === viewerUserId)) {
					return yield* new RoomNotFoundError({ roomId: this.gameState.roomId })
				}

				return {
					publicState: toPublicState(this.gameState),
					privateState: toPlayerPrivateState(this.gameState, viewerUserId),
				}
			}).pipe(Effect.tapCause(cause => Effect.logError(cause))),
		)
	}

	override async onConnect(connection: Connection<SessionConnectionState>, ctx: ConnectionContext) {
		await this.handleConnect(connection, ctx).pipe(Effect.runPromise)
	}

	override async onClose(connection: Connection<SessionConnectionState>) {
		await this.handleClose(connection).pipe(Effect.runPromise)
	}

	override async alarm() {
		await super.alarm()
		await this.handleAlarm().pipe(Effect.runPromise)
	}

	/** Client Method: Applies an action to the game state. */
	@callable()
	playAction(action: GameAction): Promise<PlayActionRpcWire> {
		return runAgentRpcPromise(
			Schema.Void,
			PlayActionErrorSchema,
			Effect.gen({ self: this }, function* () {
				const { connection } = getCurrentAgent()
				const session = connection?.state as SessionConnectionState | null
				if (!connection || !session?.userId) {
					return yield* new NoActiveSessionError({
						action: action.type,
						phase: this.gameState?.phase ?? "lobby",
					})
				}

				yield* this.applyPlayAction(action, session.userId)
			}).pipe(
				Effect.withLogSpan("GameRoom.playAction"),
				Effect.tapCause(cause => Effect.logError(cause)),
			),
		)
	}

	/** Loads storage, syncs alarms/registry, and runs any pending bot turns after restart. */
	private initialize() {
		return Effect.gen({ self: this }, function* () {
			yield* this.load()
			if (this.gameState) {
				this.syncPublicState()
			}
			this.syncRoomAlarms()
			yield* this.syncRegistry()
			if (!this.gameState) return
			const botMoved = yield* this.runBotTurns()
			if (!botMoved) return
			// Bot turns never change lobby-list fields; skip LobbyRegistry RPC.
			yield* this.commitAndBroadcast()
		})
	}

	/** Creates lobby state for a new room. */
	private createRoom(params: CreateRoomParams) {
		if (this.gameState) return Effect.void
		return Effect.gen({ self: this }, function* () {
			this.gameState = yield* createInitialGameState(
				params.roomId,
				params.name,
				params.hostId,
				params.hostName,
				{},
				params.hostImage ?? null,
			)
			yield* this.commitAndBroadcast({ registry: true })
			this.markRoomIdleIfEmpty()
		})
	}

	/** Handles a new WebSocket connection. */
	private handleConnect(connection: Connection<SessionConnectionState>, ctx: ConnectionContext) {
		return Effect.gen({ self: this }, function* () {
			const url = new URL(ctx.request.url)

			if (!this.gameState) {
				connection.close(1008, "Room not found")
				return
			}

			const query = decodeGameRoomConnectQuery(url.searchParams)
			if (!query) {
				connection.close(1008, "Invalid or missing userId")
				return
			}
			const { userId, displayName, token: presentedToken } = query

			if (isBotUserId(userId)) {
				connection.close(1008, "Bots cannot connect via WebSocket")
				return
			}

			if (!this.gameState.players.some(p => p.userId === userId)) {
				connection.close(1008, "Not a member of this room")
				return
			}

			const { hasOtherConnections, activeToken } = this.findOtherUserSession(userId, connection)
			const decision = resolveReconnectSession({
				presentedToken,
				activeToken,
				hasOtherConnections,
			})
			switch (decision.action) {
				case "reject":
					connection.close(decision.code, decision.reason)
					return
				case "accept":
					break
				default: {
					const _exhaustive: never = decision
					return _exhaustive
				}
			}

			this.clearRoomIdle()
			connection.setState({
				userId,
				displayName,
				reconnectToken: decision.reconnectToken,
			})
			if (decision.closeOthers) {
				yield* this.closeOtherSocketsForUser(userId, connection)
			}
			yield* connSend(
				connection,
				createEnvelope("event", "reconnect_token", { token: decision.reconnectToken }),
			)

			yield* this.markPlayerConnected(userId)
			const botMoved = yield* this.runBotTurns()
			// Bot steps already commitAndBroadcast; only refresh clients when nothing else ran.
			if (!botMoved) yield* this.syncClients()
		})
	}

	/** Applies a client action and broadcasts updated state. */
	private applyPlayAction(action: GameAction, userId: UserId) {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState) return

			const previousRegistryKey = this.lobbyRegistryKey(this.gameState)
			const parsedAction = yield* parseGameAction(action.type, action, this.gameState.phase)
			const phase = this.gameState.phase

			this.gameState = yield* applyAction(this.gameState, parsedAction, userId).pipe(
				Effect.flatMap(decodeKnownGameState),
				Effect.mapError(error =>
					Schema.isSchemaError(error)
						? new InvalidActionError({
								action: parsedAction.type,
								phase,
								reason: "Invalid game state",
							})
						: error,
				),
			)

			this.processTradeExpiries()
			yield* this.runBotTurns()
			this.syncRoomAlarms()
			if (!this.gameState) return
			// Only hit LobbyRegistry when lobby-list fields changed (join/leave/kick/start/
			// visibility/player count/settings) — not on every in-game play action.
			yield* this.commitAndBroadcast({
				registry: previousRegistryKey !== this.lobbyRegistryKey(this.gameState),
			})

			if (parsedAction.type === "kick_player" && this.gameState) {
				yield* this.closeSocketsForUser(parsedAction.playerId)
				yield* this.notifyUserSession(parsedAction.playerId, {
					type: "room_kicked",
					payload: { roomId: this.gameState.roomId },
				})
			}
		})
	}

	/** Records lobby leave or in-game disconnect when the last socket for a user closes. */
	private handleClose(connection: Connection<SessionConnectionState>): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState) return

			const session = connection.state
			if (!session?.userId) return

			const { userId } = session
			if (yield* this.isUserConnected(userId, connection)) return

			const state = this.gameState

			if (state.phase === "lobby") {
				const nextState = handleLobbyLeave(state, userId)
				if (!nextState) return

				this.gameState = nextState
				yield* this.commitAndBroadcast({ registry: true })
				this.markRoomIdleIfEmpty()
				return
			}

			if (state.disconnectedUserIds.includes(userId)) return

			this.gameState = {
				...appendLog(state, { kind: "player_disconnected", userId }),
				disconnectedUserIds: [...state.disconnectedUserIds, userId],
			}
			yield* this.commitAndBroadcast()

			if (
				shouldOfferPendingReconnectOnDisconnect(this.gameState.phase) &&
				this.gameState.players.some(p => p.userId === userId)
			) {
				yield* this.notifyUserSession(userId, {
					type: "room_disconnected",
					payload: {
						roomId: this.gameState.roomId,
						roomName: this.gameState.name,
					},
				})
			}

			this.markRoomIdleIfEmpty()
		})
	}

	/** Runs idle cleanup, trade expiry, turn timers, and bot turns on alarm. */
	private handleAlarm(): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			const now = Date.now()
			if (yield* this.shouldCleanupRoom(now)) return
			if (!this.gameState) return

			let state = this.gameState
			let changed = false

			const tradeBefore = state.activeTradeOffers.length
			state = processExpiredTradeOffers(state, now)
			if (state.activeTradeOffers.length !== tradeBefore) {
				changed = true
			}
			this.gameState = state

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
					this.gameState = state
					changed = true
				}
			}

			const botChanged = yield* this.runBotTurns()
			if (changed || botChanged) {
				// Turn timers / trade expiry / bots do not affect the public lobby listing.
				yield* this.commitAndBroadcast()
			}

			this.syncRoomAlarms()
		})
	}

	/** Applies one bot decision: mutate state, persist, and broadcast when connected. */
	private commitBotStep(decision: BotDecision): Effect.Effect<boolean> {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState) return false

			let applied = yield* applyAction(this.gameState, decision.action, decision.playerId).pipe(
				Effect.flatMap(decodeKnownGameState),
				Effect.option,
			)

			if (Option.isNone(applied) && this.gameState.phase === "setup") {
				const fallback = pickFallbackSetupAction(this.gameState, decision.playerId)
				if (fallback) {
					applied = yield* applyAction(this.gameState, fallback, decision.playerId).pipe(
						Effect.flatMap(decodeKnownGameState),
						Effect.option,
					)
				}
			}

			if (Option.isNone(applied)) return false

			this.gameState = applied.value
			this.processTradeExpiries()
			yield* this.commitAndBroadcast()
			return true
		})
	}

	/** Applies bot actions until no bot needs to act. */
	private runBotTurns(maxSteps = 64): Effect.Effect<boolean> {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState) return false
			this.gameState = prepareBotActionState(this.gameState)
			let changed = false
			let actionsOnCurrentTurn = 0
			let turnPlayerId: string | null = null

			for (let step = 0; step < maxSteps; step++) {
				if (step > 0) {
					yield* Effect.sleep(BOT_ACTION_DELAY_MS)
				}

				let decision = yield* pickNextBotAction(this.gameState)
				if (!decision) decision = botEndTurnDecision(this.gameState)
				if (!decision) break

				const actingPlayer = getCurrentPlayer(this.gameState)?.userId ?? decision.playerId
				if (actingPlayer !== turnPlayerId) {
					turnPlayerId = actingPlayer
					actionsOnCurrentTurn = 0
				}
				actionsOnCurrentTurn++

				let applied = yield* this.commitBotStep(decision)
				if (!applied) {
					const fallback = botEndTurnDecision(this.gameState)
					applied = fallback ? yield* this.commitBotStep(fallback) : false
					if (!applied) break
				}
				changed = true

				if (this.gameState.phase === "playing" && decision.action.type === "end_turn") {
					actionsOnCurrentTurn = 0
				}

				const stillBotTurn =
					this.gameState.phase === "playing" &&
					isBotUserId(getCurrentPlayer(this.gameState)?.userId ?? "") &&
					canAutoEndTurn(this.gameState)

				if (stillBotTurn && actionsOnCurrentTurn >= 10) {
					const forced = botEndTurnDecision(this.gameState)
					if (forced) yield* this.commitBotStep(forced)
					break
				}
			}

			const trailingEnd = botEndTurnDecision(this.gameState)
			if (trailingEnd) {
				const ended = yield* this.commitBotStep(trailingEnd)
				if (ended) changed = true
			}

			if (changed) {
				this.syncRoomAlarms()
			}
			return changed
		})
	}

	/** Returns whether `userId` still has another open socket (optionally ignoring `except`). */
	private isUserConnected(userId: UserId, except?: Connection): Effect.Effect<boolean> {
		return Effect.sync(() => {
			for (const conn of this.getConnections<SessionConnectionState>()) {
				if (conn === except) continue
				if (conn.state?.userId === userId) return true
			}
			return false
		})
	}

	/** Clears disconnected status and notifies the user's session DO on reconnect. */
	private markPlayerConnected(userId: UserId): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState) return
			let state = this.gameState

			const wasDisconnected = state.disconnectedUserIds.includes(userId)
			if (!wasDisconnected) return
			state = appendLog(state, { kind: "player_reconnected", userId })
			state = {
				...state,
				disconnectedUserIds: state.disconnectedUserIds.filter(id => id !== userId),
			}

			this.gameState = state
			this.persist()
			yield* this.notifyUserSession(userId, {
				type: "room_reconnected",
				payload: { roomId: this.gameState.roomId },
			})
		})
	}

	/** Persists authoritative state and publishes to Agent SQL and connected clients. */
	private commitAndBroadcast(options?: { registry?: boolean }) {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState) return

			const previousPhase = this.lastCommittedPhase
			this.persist()
			if (options?.registry) yield* this.syncRegistry()
			this.syncPublicState()
			yield* this.syncPrivateStates()

			if (shouldClearPendingReconnectOnPhaseCommit(previousPhase, this.gameState.phase)) {
				yield* this.clearPendingReconnectForUserIds(this.gameState.disconnectedUserIds)
			}
			this.lastCommittedPhase = this.gameState.phase
		})
	}

	/** Pushes shared public state via Agents sync and refreshes per-player private overlays. */
	private syncClients() {
		return Effect.gen({ self: this }, function* () {
			this.syncPublicState()
			yield* this.syncPrivateStates()
		})
	}

	/** Broadcasts the shared public snapshot to all connected clients. */
	private syncPublicState() {
		if (!this.gameState) return
		publishFromAuthoritativeState(this, this.gameState)
	}

	/** Refreshes per-player private overlays on all open sockets. */
	private syncPrivateStates() {
		if (!this.gameState) return Effect.void
		return syncPrivateStatesForConnections(
			() => this.getConnections<SessionConnectionState>(),
			this.gameState,
		)
	}

	/** Finds other live sockets for `userId` and their active reconnect token. */
	private findOtherUserSession(
		userId: UserId,
		except: Connection,
	): { hasOtherConnections: boolean; activeToken: ReconnectToken | null } {
		let hasOtherConnections = false
		let activeToken: ReconnectToken | null = null
		for (const conn of this.getConnections<SessionConnectionState>()) {
			if (conn === except) continue
			if (conn.state?.userId !== userId) continue
			hasOtherConnections = true
			activeToken ??= conn.state.reconnectToken
		}
		return { hasOtherConnections, activeToken }
	}

	/** Closes other sockets for `userId`, leaving `except` open (session takeover / dedup). */
	private closeOtherSocketsForUser(userId: UserId, except: Connection): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			for (const conn of this.getConnections<SessionConnectionState>()) {
				if (conn === except) continue
				if (conn.state?.userId === userId) {
					yield* connClose(conn, 1008, "Replaced by new session")
				}
			}
		})
	}

	/** Closes every socket owned by `userId`. */
	private closeSocketsForUser(userId: UserId): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			for (const conn of this.getConnections<SessionConnectionState>()) {
				if (conn.state?.userId === userId) {
					yield* connClose(conn, 1008, "Kicked from room")
				}
			}
		})
	}

	/** Removes expired trade offers and reschedules alarms when any were dropped. */
	private processTradeExpiries() {
		if (!this.gameState) return
		let state = this.gameState

		const before = state.activeTradeOffers.length
		state = processExpiredTradeOffers(state, Date.now())

		this.gameState = state
		if (this.gameState.activeTradeOffers.length !== before) {
			this.persist()
		}
		this.syncRoomAlarms()
	}

	/** Adds a player in lobby phase, or refreshes identity if they are already seated. */
	private joinRoom(userId: UserId, displayName: string, image: string | null = null) {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState) {
				yield* new RoomNotFoundError({ roomId: asRoomId(this.ctx.id.name ?? "unknown") })
			}

			const state = this.gameState!

			if (isLobbyBanned(state, userId)) {
				yield* new PlayerBannedFromRoomError({ roomId: state.roomId })
			}

			if (state.players.some(p => p.userId === userId)) {
				this.gameState = {
					...state,
					players: state.players.map(p =>
						p.userId === userId
							? {
									...p,
									displayName,
									image,
								}
							: p,
					),
					playerStates: state.playerStates.map(p =>
						p.userId === userId
							? {
									...p,
									displayName,
								}
							: p,
					),
				}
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
			this.gameState = {
				...state,
				players: [
					...state.players,
					{
						userId,
						displayName,
						isHost: false,
						ready: false,
						color,
						...(image ? { image } : {}),
					},
				],
			}
		})
	}

	/** True when at least one WebSocket is connected. */
	private hasActiveConnections(): boolean {
		for (const _ of this.getConnections()) return true
		return false
	}

	/** Cancels the idle-since marker when a client connects. */
	private clearRoomIdle() {
		this.ctx.storage.kv.delete(IDLE_SINCE_STORAGE_KEY)
		this.syncRoomAlarms()
	}

	/** Records when the room became connectionless and schedules idle cleanup. */
	private markRoomIdleIfEmpty() {
		if (this.hasActiveConnections() || !this.gameState) return
		const existing = this.ctx.storage.kv.get<number>(IDLE_SINCE_STORAGE_KEY)
		if (existing == null) {
			this.ctx.storage.kv.put(IDLE_SINCE_STORAGE_KEY, Date.now())
		}
		this.syncRoomAlarms()
	}

	/**
	 * Deletes the room when it has been empty for {@link ROOM_IDLE_CLEANUP_MS}.
	 * @returns `true` if cleanup ran and alarm handling should stop.
	 */
	private shouldCleanupRoom(now: number) {
		return Effect.gen({ self: this }, function* () {
			if (this.hasActiveConnections()) return false

			const idleSince = this.ctx.storage.kv.get<number>(IDLE_SINCE_STORAGE_KEY)
			if (idleSince == null) return false
			if (now < idleSince + ROOM_IDLE_CLEANUP_MS) return false

			yield* this.cleanupRoom()
			return true
		})
	}

	/** Unregisters from the lobby and clears all durable storage via `deleteAll()`. */
	private cleanupRoom() {
		return Effect.gen({ self: this }, function* () {
			if (this.gameState?.roomId && this.env.LOBBY_REGISTRY) {
				const stub = yield* Effect.promise(() => this.lobbyRegistry())
				yield* Effect.promise(() => stub.unregister({ roomId: this.gameState!.roomId }))
			}

			if (this.gameState) {
				yield* this.clearPendingReconnectForUserIds(
					this.gameState.players.map(player => player.userId),
				)
			}

			void this.ctx.storage.deleteAll()
		})
	}

	/** Resolves the lobby registry stub after `onStart` (migrations) via Agents SDK routing. */
	private lobbyRegistry() {
		if (!this.env.LOBBY_REGISTRY) {
			throw new Error("LOBBY_REGISTRY binding is not configured")
		}
		return getAgentByName(this.env.LOBBY_REGISTRY, "global")
	}

	/** Schedules the next alarm for turn timer, trade expiry, or idle deletion. */
	private syncRoomAlarms() {
		const deadlines: number[] = []
		const state = this.gameState
		if (state) {
			const turnDeadline = getTurnTimerDeadline(state)
			if (turnDeadline != null) deadlines.push(turnDeadline)
			const tradeDeadline = minTradeOfferExpiry(state)
			if (tradeDeadline != null) deadlines.push(tradeDeadline)
		}
		if (!this.hasActiveConnections() && state) {
			const idleSince = this.ctx.storage.kv.get<number>(IDLE_SINCE_STORAGE_KEY)
			if (idleSince != null) {
				deadlines.push(idleSince + ROOM_IDLE_CLEANUP_MS)
			}
		}
		if (deadlines.length === 0) {
			void this.ctx.storage.deleteAlarm()
			return
		}
		void this.ctx.storage.setAlarm(Math.min(...deadlines))
	}

	/** Writes the in-memory game state to durable storage. */
	private persist() {
		if (!this.gameState) return
		this.ctx.storage.kv.put("gameState", this.gameState)
	}

	/** Hydrates game state from storage via {@link decodeStoredGameState}. */
	private load() {
		return Effect.gen({ self: this }, function* () {
			const raw = this.ctx.storage.kv.get<unknown>("gameState")
			this.gameState = yield* decodeStoredGameState(raw)
			if (this.gameState) {
				this.lastCommittedPhase = this.gameState.phase
				this.syncRoomAlarms()
			}
		})
	}

	/** Posts a session notification to the player's `UserSession` agent. */
	private notifyUserSession(userId: UserId, body: NotifyBody) {
		if (isBotUserId(userId)) return Effect.void
		if (!this.env.USER_SESSION) return Effect.void

		return Effect.promise(async () => {
			const stub = await getAgentByName(this.env.USER_SESSION, userId)
			return stub.notify(body)
		})
	}

	/** Clears pending reconnect for the given seated players. */
	private clearPendingReconnectForUserIds(userIds: readonly UserId[]) {
		if (!this.gameState) return Effect.void
		const { roomId } = this.gameState
		return Effect.forEach(userIds, userId =>
			this.notifyUserSession(userId, { type: "room_closed", payload: { roomId } }),
		)
	}

	/** Fingerprint of LobbyRegistry listing fields for the given state. */
	private lobbyRegistryKey(state: GameState): string {
		return lobbyRegistryAdvertisementKey({
			roomId: state.roomId,
			name: state.name,
			hostName: state.players.find(p => p.isHost)?.displayName ?? "",
			isPublic: state.isPublic,
			phase: state.phase,
			playerCount: state.players.length,
			maxPlayers: MAX_PLAYERS,
			settings: state.settings,
		})
	}

	/** Registers or unregisters this room in the global lobby listing. */
	private syncRegistry() {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState || !this.env.LOBBY_REGISTRY) return

			const key = this.lobbyRegistryKey(this.gameState)
			if (key === this.lastLobbyRegistryKey) return

			const stub = yield* Effect.promise(() => this.lobbyRegistry())
			const shouldAdvertise = shouldAdvertisePublicRoom({
				isPublic: this.gameState.isPublic,
				phase: this.gameState.phase,
				playerCount: this.gameState.players.length,
			})

			if (shouldAdvertise) {
				yield* Effect.promise(() =>
					stub.register({
						roomId: this.gameState!.roomId,
						name: this.gameState!.name,
						hostName: this.gameState!.players.find(p => p.isHost)?.displayName ?? "",
						playerCount: this.gameState!.players.length,
						maxPlayers: MAX_PLAYERS,
						settings: this.gameState!.settings,
					}),
				)
			} else {
				yield* Effect.promise(() => stub.unregister({ roomId: this.gameState!.roomId }))
			}
			this.lastLobbyRegistryKey = key
		})
	}
}
