import type { CreateRoomParams, GameAction, JoinRoomBody } from "@/shared/game/protocol"
import type { GameState } from "@/shared/game/protocol/state/game"
import type { GamePhase } from "@/shared/game/types"
import * as Cloudflare from "alchemy/Cloudflare"
import { env } from "cloudflare:workers"
import { Effect, Option, Schema } from "effect"
import { LobbyPresence } from "@/backend/durable-objects/game-room-lobby-presence"
import {
	broadcastPublicState,
	syncPrivateStatesForSockets,
} from "@/backend/durable-objects/game-room-sync"
import { lobbyRegistryRpc } from "@/backend/durable-objects/lobby-registry-rpc"
import { shouldClearPendingReconnectOnPhaseCommit } from "@/backend/durable-objects/pending-reconnect"
import {
	lobbyRegistryAdvertisementKey,
	shouldAdvertisePublicRoom,
} from "@/backend/durable-objects/public-room-list"
import { userSessionRpc } from "@/backend/durable-objects/user-session-rpc"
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
import { isLobbyBanned } from "@/shared/game/core/lobby-actions"
import { resolveHostIdOnJoin } from "@/shared/game/core/lobby-host"
import {
	createInitialGameState,
	getCurrentPlayer,
	PLAYER_COLORS,
	toPlayerPrivateState,
	toPublicState,
} from "@/shared/game/core/state-types"
import { type NotifyBody, parseGameAction } from "@/shared/game/protocol"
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
	runAgentRpc,
	ViewerSnapshotSchema,
	type LobbyVoidRpcWire,
	type PlayActionRpcWire,
	type ViewerSnapshotRpcWire,
} from "@/shared/rpc"
import {
	decodeReconnectTokenOrNull,
	decodeUserIdOrNull,
	asRoomId,
	createReconnectToken,
	type ReconnectToken,
	type UserId,
} from "@/shared/types/ids"

/** Room is deleted after this long with no active WebSocket connections. */
export const ROOM_IDLE_CLEANUP_MS = 60 * 60 * 1000

export const IDLE_SINCE_STORAGE_KEY = "idleSince:v1"

type SessionConnectionState = {
	userId: UserId
	displayName: string
	reconnectToken: ReconnectToken
}

type RoomState = Cloudflare.DurableObjectState["Service"]

function readSession(socket: Cloudflare.WebSocket): SessionConnectionState | null {
	const raw = socket.deserializeAttachment<SessionConnectionState>()
	if (!raw) return null
	const userId = decodeUserIdOrNull(raw.userId)
	const reconnectToken = decodeReconnectTokenOrNull(raw.reconnectToken)
	if (!userId || !reconnectToken) return null
	return {
		userId,
		displayName: raw.displayName || "Player",
		reconnectToken,
	}
}

/** Authoritative game room: RPC bootstrap, WebSockets, alarms, lobby registry sync. */
export class GameRoomRuntime {
	private gameState: GameState | null = null

	private lastCommittedPhase: GamePhase | undefined = undefined

	/** Last LobbyRegistry advertisement fingerprint successfully synced from this isolate. */
	private lastLobbyRegistryKey: string | null = null

	/** Lobby leave-grace + socket presence policy (extracted to keep this DO under 1k lines). */
	private readonly lobbyPresence = new LobbyPresence({
		getState: () => this.gameState,
		setState: state => {
			this.gameState = state
		},
		isUserConnected: userId => this.isUserConnected(userId),
		commitAndBroadcast: options => this.commitAndBroadcast(options),
		notifyRoomDisconnected: (userId, room) =>
			this.notifyUserSession(userId, {
				type: "room_disconnected",
				payload: { roomId: room.roomId, roomName: room.name },
			}),
		markRoomIdleIfEmpty: () => this.markRoomIdleIfEmpty(),
		waitUntil: promise => this.state.raw.waitUntil(promise),
		ensureLobbySeat: (userId, displayName) =>
			Effect.gen({ self: this }, function* () {
				const seated = yield* this.joinRoom(userId, displayName, null).pipe(Effect.option)
				return (
					Option.isSome(seated) && (this.gameState?.players.some(p => p.userId === userId) ?? false)
				)
			}),
	})

	constructor(private readonly state: RoomState) {}

	private get env(): Env {
		return env
	}

	private get kv() {
		return this.state.storage.kv
	}

	private sockets() {
		return this.state.raw.getWebSockets().map(raw => {
			const socket = Cloudflare.fromWebSocket(raw)
			return { raw, socket, state: readSession(socket) }
		})
	}

	private hasSession(userId: UserId) {
		return this.sockets().some(conn => conn.state?.userId === userId)
	}

	/** Effect handlers the Alchemy Durable Object publishes. */
	handlers() {
		return {
			create: (params: CreateRoomParams): Effect.Effect<LobbyVoidRpcWire> =>
				runAgentRpc(
					Schema.Void,
					LobbyRpcErrorSchema,
					this.createRoom(params).pipe(Effect.tapCause(cause => Effect.logError(cause))),
				),
			join: (params: JoinRoomBody): Effect.Effect<LobbyVoidRpcWire> =>
				runAgentRpc(
					Schema.Void,
					LobbyRpcErrorSchema,
					Effect.gen({ self: this }, function* () {
						yield* this.joinRoom(params.userId, params.displayName, params.image ?? null)
						yield* this.commitAndBroadcast({ registry: true })
					}).pipe(Effect.tapCause(cause => Effect.logError(cause))),
				),
			getSnapshot: (viewerUserId: UserId): Effect.Effect<ViewerSnapshotRpcWire> =>
				runAgentRpc(
					ViewerSnapshotSchema,
					LobbyRpcErrorSchema,
					Effect.gen({ self: this }, function* () {
						if (!this.gameState) {
							return yield* new RoomNotFoundError({
								roomId: asRoomId(this.state.id.name ?? "unknown"),
							})
						}

						if (!this.gameState.players.some(p => p.userId === viewerUserId)) {
							return yield* new RoomNotFoundError({ roomId: this.gameState.roomId })
						}

						return {
							publicState: toPublicState(this.gameState),
							privateState: toPlayerPrivateState(this.gameState, viewerUserId),
						}
					}).pipe(Effect.tapCause(cause => Effect.logError(cause))),
				),
			playAction: (input: {
				action: GameAction
				userId: UserId
			}): Effect.Effect<PlayActionRpcWire> =>
				runAgentRpc(
					Schema.Void,
					PlayActionErrorSchema,
					Effect.gen({ self: this }, function* () {
						const actionType = input.action.type
						if (!this.hasSession(input.userId)) {
							return yield* new NoActiveSessionError({
								action: actionType,
								phase: this.gameState?.phase ?? "lobby",
							})
						}
						yield* this.applyPlayAction(input.action, input.userId)
					}).pipe(
						Effect.withLogSpan("GameRoom.playAction"),
						Effect.tapCause(cause => Effect.logError(cause)),
					),
				),
			fetch: (socket: Cloudflare.WebSocket, url: URL) => this.handleConnect(socket, url),
			alarm: () => this.handleAlarm(),
			closeSocket: (socket: Cloudflare.WebSocket) => this.handleClose(socket),
		}
	}

	/** Loads storage, syncs alarms/registry, and runs any pending bot turns after restart. */
	start() {
		return Effect.gen({ self: this }, function* () {
			yield* this.load()
			if (this.gameState) {
				yield* this.syncPublicState()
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
	private handleConnect(socket: Cloudflare.WebSocket, url: URL) {
		return Effect.gen({ self: this }, function* () {
			const reject = (reason: string) => socket.close(1008, reason).pipe(Effect.ignore)

			if (!this.gameState) {
				yield* reject("Room not found")
				return
			}

			const userIdParam = url.searchParams.get("userId")
			const userId = userIdParam ? decodeUserIdOrNull(userIdParam) : null
			if (!userId) {
				yield* reject("Invalid or missing userId")
				return
			}

			const displayName = url.searchParams.get("displayName") ?? "Player"
			const tokenParam = url.searchParams.get("token")
			const reconnectToken =
				(tokenParam ? decodeReconnectTokenOrNull(tokenParam) : null) ?? createReconnectToken()

			if (isBotUserId(userId)) {
				yield* reject("Bots cannot connect via WebSocket")
				return
			}

			const allowed = yield* this.lobbyPresence.onSocketOpened(userId, displayName)
			if (!allowed) {
				yield* reject("Not a member of this room")
				return
			}

			this.clearRoomIdle()
			socket.serializeAttachment({ userId, displayName, reconnectToken })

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

			if (phase === "lobby" && this.gameState.phase !== "lobby") {
				yield* this.lobbyPresence.onLeftLobbyPhase()
			}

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
	private handleClose(socket: Cloudflare.WebSocket): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState) return

			const session = readSession(socket)
			if (!session?.userId) return

			const { userId } = session
			if (yield* this.isUserConnected(userId, socket)) return

			yield* this.lobbyPresence.onSocketClosed(userId)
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
	private isUserConnected(userId: UserId, except?: Cloudflare.WebSocket): Effect.Effect<boolean> {
		return Effect.sync(() => {
			for (const conn of this.sockets()) {
				if (except && conn.raw === except.ws) continue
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
			yield* this.syncPublicState()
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
			yield* this.syncPublicState()
			yield* this.syncPrivateStates()
		})
	}

	/** Broadcasts the shared public snapshot to all connected clients. */
	private syncPublicState() {
		if (!this.gameState) return Effect.void
		const gameState = this.gameState
		return broadcastPublicState(
			this.sockets().map(conn => conn.socket),
			gameState,
		)
	}

	/** Refreshes per-player private overlays on all open sockets. */
	private syncPrivateStates() {
		if (!this.gameState) return Effect.void
		return syncPrivateStatesForSockets(
			this.sockets().flatMap(conn =>
				conn.state?.userId ? [{ socket: conn.socket, userId: conn.state.userId }] : [],
			),
			this.gameState,
		)
	}

	/** Closes every socket owned by `userId`. */
	private closeSocketsForUser(userId: UserId): Effect.Effect<void> {
		return Effect.gen({ self: this }, function* () {
			for (const conn of this.sockets()) {
				if (conn.state?.userId === userId) {
					yield* conn.socket.close(1008, "Kicked from room").pipe(Effect.ignore)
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
				yield* new RoomNotFoundError({ roomId: asRoomId(this.state.id.name ?? "unknown") })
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
			const hostId = resolveHostIdOnJoin(state, userId)
			this.gameState = {
				...state,
				hostId,
				players: [
					...state.players,
					{
						userId,
						displayName,
						isHost: userId === hostId,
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
		return this.state.raw.getWebSockets().length > 0
	}

	/** Cancels the idle-since marker when a client connects. */
	private clearRoomIdle() {
		this.kv.delete(IDLE_SINCE_STORAGE_KEY)
		this.syncRoomAlarms()
	}

	/** Records when the room became connectionless and schedules idle cleanup. */
	private markRoomIdleIfEmpty() {
		if (this.hasActiveConnections() || !this.gameState) return
		const existing = this.kv.get<number>(IDLE_SINCE_STORAGE_KEY)
		if (existing == null) {
			this.kv.put(IDLE_SINCE_STORAGE_KEY, Date.now())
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

			const idleSince = this.kv.get<number>(IDLE_SINCE_STORAGE_KEY)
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
				const stub = this.lobbyRegistry()
				yield* Effect.promise(() => stub.unregister({ roomId: this.gameState!.roomId }))
			}

			if (this.gameState) {
				yield* this.clearPendingReconnectForUserIds(
					this.gameState.players.map(player => player.userId),
				)
			}

			void this.state.raw.storage.deleteAll()
		})
	}

	/** Resolves the lobby registry stub. Alchemy schemaless RPC, not the Agents SDK. */
	private lobbyRegistry() {
		if (!this.env.LOBBY_REGISTRY) {
			throw new Error("LOBBY_REGISTRY binding is not configured")
		}
		return lobbyRegistryRpc(this.env.LOBBY_REGISTRY)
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
			const idleSince = this.kv.get<number>(IDLE_SINCE_STORAGE_KEY)
			if (idleSince != null) {
				deadlines.push(idleSince + ROOM_IDLE_CLEANUP_MS)
			}
		}
		if (deadlines.length === 0) {
			void this.state.raw.storage.deleteAlarm()
			return
		}
		void this.state.raw.storage.setAlarm(Math.min(...deadlines))
	}

	/** Writes the in-memory game state to durable storage. */
	private persist() {
		if (!this.gameState) return
		this.kv.put("gameState", this.gameState)
	}

	/** Hydrates game state from storage via {@link decodeStoredGameState}. */
	private load() {
		return Effect.gen({ self: this }, function* () {
			const raw = this.kv.get<unknown>("gameState")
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

		return Effect.promise(() => userSessionRpc(this.env.USER_SESSION, userId).notify(body))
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
			hostName: state.players.find(p => p.userId === state.hostId)?.displayName ?? "",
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

			const stub = this.lobbyRegistry()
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
						hostName:
							this.gameState!.players.find(p => p.userId === this.gameState!.hostId)?.displayName ??
							"",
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
