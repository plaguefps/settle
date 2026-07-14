import type { ClaimMode, CreateRoomParams, GameAction, JoinRoomBody } from "@/shared/game/protocol"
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
import {
	claimUserRoom,
	dissolveReconnectMembership,
	releaseUserRoom,
} from "@/backend/durable-objects/game-room-membership"
import {
	detachGameRoomUser,
	handleGameRoomConnect,
	type GameRoomSessionHost,
	type SessionConnectionState,
} from "@/backend/durable-objects/game-room-session"
import {
	publishFromAuthoritativeState,
	syncPrivateStatesForConnections,
} from "@/backend/durable-objects/game-room-sync"
import { shouldClearPendingReconnectOnPhaseCommit } from "@/backend/durable-objects/pending-reconnect"
import {
	lobbyRegistryAdvertisementKey,
	shouldAdvertisePublicRoom,
} from "@/backend/durable-objects/public-room-list"
import { InvalidActionError } from "@/shared/errors/game"
import {
	PlayerBannedFromRoomError,
	RoomFullError,
	RoomNotFoundError,
	RoomNotJoinableError,
} from "@/shared/errors/lobby"
import { isAutomatedSeat, isBotPlayer } from "@/shared/game/bots/bot-player"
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
import { isLobbyBanned } from "@/shared/game/core/lobby-actions"
import {
	createInitialGameState,
	getCurrentPlayer,
	PLAYER_COLORS,
	toPlayerPrivateState,
	toPublicState,
} from "@/shared/game/core/state-types"
import { parseGameAction } from "@/shared/game/protocol"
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
import { asRoomId, type UserId } from "@/shared/types/ids"

/** Room is deleted after this long with no active WebSocket connections. */
export const ROOM_IDLE_CLEANUP_MS = 60 * 60 * 1000

export const IDLE_SINCE_STORAGE_KEY = "idleSince:v1"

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
				yield* this.joinRoom(params.userId, params.displayName, params.image ?? null, params.mode)
				yield* this.commitAndBroadcast({ registry: true })
			}).pipe(Effect.tapCause(cause => Effect.logError(cause))),
		)
	}

	/**
	 * Server Method: Force-leaves a user (session override).
	 * Lobby removes the seat; in-game hands the seat to bot AI, closes sockets, and releases membership.
	 */
	async forceLeave(userId: UserId): Promise<LobbyVoidRpcWire> {
		return runAgentRpcPromise(
			Schema.Void,
			LobbyRpcErrorSchema,
			detachGameRoomUser(this.sessionHost(), userId, "force-override").pipe(
				Effect.tapCause(cause => Effect.logError(cause)),
			),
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
		await handleGameRoomConnect(this.sessionHost(), connection, ctx).pipe(Effect.runPromise)
	}

	override async onClose(connection: Connection<SessionConnectionState>) {
		await Effect.gen({ self: this }, function* () {
			const session = connection.state
			if (!session?.userId) return
			yield* detachGameRoomUser(this.sessionHost(), session.userId, "socket-close", {
				except: connection,
			})
		}).pipe(
			Effect.tapError(error => Effect.logError(error)),
			Effect.catch(() => Effect.void),
			Effect.runPromise,
		)
	}

	override async alarm() {
		await super.alarm()
		await this.handleAlarm().pipe(
			Effect.tapError(error => Effect.logError(error)),
			Effect.catch(() => Effect.void),
			Effect.runPromise,
		)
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

				const seated = this.gameState?.players.find(p => p.userId === session.userId)
				if (!seated || isBotPlayer(seated)) {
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
			yield* claimUserRoom(this.env, params.hostId, params.roomId, params.name, params.mode)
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
		}).pipe(
			Effect.tapError(() =>
				Effect.gen({ self: this }, function* () {
					yield* releaseUserRoom(this.env, params.hostId, params.roomId)
					// Roll back a partial create so retries are not stuck on a ghost room + claim.
					if (this.gameState?.roomId !== params.roomId) return
					if (this.env.LOBBY_REGISTRY) {
						const stub = yield* Effect.promise(() => this.lobbyRegistry())
						yield* Effect.promise(() => stub.unregister({ roomId: params.roomId })).pipe(
							Effect.catch(() => Effect.void),
						)
					}
					this.gameState = null
					this.ctx.storage.kv.delete("gameState")
				}),
			),
		)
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

			if (parsedAction.type === "kick_player") {
				yield* detachGameRoomUser(this.sessionHost(), parsedAction.playerId, "kick")
			}
		})
	}

	/** Runs idle cleanup, trade expiry, turn timers, and bot turns on alarm. */
	private handleAlarm() {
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
	private commitBotStep(decision: BotDecision) {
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
	private runBotTurns(maxSteps = 64) {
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
					isAutomatedSeat(this.gameState, getCurrentPlayer(this.gameState)?.userId ?? "") &&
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
				yield* dissolveReconnectMembership(
					this.env,
					this.gameState.roomId,
					this.gameState.disconnectedUserIds,
				)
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
	private joinRoom(
		userId: UserId,
		displayName: string,
		image: string | null = null,
		mode: ClaimMode = "exclusive",
	) {
		return Effect.gen({ self: this }, function* () {
			if (!this.gameState) {
				yield* new RoomNotFoundError({ roomId: asRoomId(this.ctx.id.name ?? "unknown") })
			}

			const state = this.gameState!

			if (isLobbyBanned(state, userId)) {
				yield* new PlayerBannedFromRoomError({ roomId: state.roomId })
			}

			const seated = state.players.find(p => p.userId === userId)
			if (seated) {
				// Force-override hands the seat to AI (`isBot`); abandonment is not reclaimable
				// and must not fall through to a duplicate lobby seat for the same userId.
				if (isBotPlayer(seated)) {
					yield* new RoomNotJoinableError({
						roomId: state.roomId,
						playerId: userId,
						roomName: state.name,
						phase: state.phase,
					})
				}

				// Reclaim: refresh identity and re-assert this room as active.
				yield* claimUserRoom(this.env, userId, state.roomId, state.name, mode)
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

			yield* claimUserRoom(this.env, userId, state.roomId, state.name, mode)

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
				const { roomId } = this.gameState
				const userIds = this.gameState.players.map(player => player.userId)
				yield* dissolveReconnectMembership(this.env, roomId, userIds)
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

	/** Binds GameRoom instance state to session connect/detach helpers. */
	private sessionHost(): GameRoomSessionHost {
		return {
			env: this.env,
			getGameState: () => this.gameState,
			setGameState: state => {
				this.gameState = state
			},
			getConnections: () => this.getConnections<SessionConnectionState>(),
			clearRoomIdle: () => this.clearRoomIdle(),
			markRoomIdleIfEmpty: () => this.markRoomIdleIfEmpty(),
			persist: () => this.persist(),
			commitAndBroadcast: options => this.commitAndBroadcast(options),
			syncClients: () => this.syncClients(),
			runBotTurns: () => this.runBotTurns(),
		}
	}
}
