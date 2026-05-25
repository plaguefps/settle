import type { GameAction, RoomView } from "@/game/protocol/messages"
import type { GameState } from "@/game/state/types"
import type { Env } from "cloudflare:workers"
import {
	Agent,
	callable,
	getAgentByName,
	getCurrentAgent,
	type Connection,
	type ConnectionContext,
} from "agents"
import { Result } from "better-result"
import { NotAuthenticatedError } from "@/errors/auth"
import { RoomFullError, RoomNotFoundError } from "@/errors/lobby"
import { RateLimitError } from "@/errors/room"
import { appErrorResponse, throwRpcError, validationResponse } from "@/errors/serialize"
import {
	initRoomBodySchema,
	joinRoomBodySchema,
	parseGameAction,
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
import { syncRoomAlarms } from "@/server/durable-objects/sync-turn-alarm"

export type GameRoomSyncedState = { revision: number }

type GameConnectionState = {
	userId: string
	displayName: string
}

const RATE_LIMIT_MS = 100

function connectionUserId(): string | undefined {
	const { connection } = getCurrentAgent<GameRoom>()
	return (connection?.state as GameConnectionState | undefined)?.userId
}

export class GameRoom extends Agent<Env, GameRoomSyncedState> {
	initialState: GameRoomSyncedState = { revision: 0 }

	private gameState: GameState | null = null
	private lastActionAt = new Map<string, number>()

	shouldConnectionBeReadonly(): boolean {
		return true
	}

	async onStart(): Promise<void> {
		await this.load()
		await syncRoomAlarms(this.ctx.storage, this.gameState)
	}

	async onRequest(request: Request): Promise<Response> {
		if (!this.gameState) {
			await this.load()
		}

		const url = new URL(request.url)

		if (url.pathname === "/init" && request.method === "POST") {
			const bodyResult = await parseRequestBody(request, initRoomBodySchema, "Invalid init body")
			if (Result.isError(bodyResult)) return validationResponse(bodyResult.error)
			const body = bodyResult.value
			this.gameState = createInitialGameState(
				body.roomId,
				body.name,
				body.hostId,
				body.hostName,
				roomSettingsSchema.parse({}),
			)
			await this.persist()
			await this.syncRegistry()
			this.bumpRevision()
			return Response.json({ ok: true })
		}

		if (url.pathname === "/join" && request.method === "POST") {
			const bodyResult = await parseRequestBody(request, joinRoomBodySchema, "Invalid join body")
			if (Result.isError(bodyResult)) return validationResponse(bodyResult.error)
			const result = this.joinRoom(bodyResult.value.userId, bodyResult.value.displayName)
			if (Result.isError(result)) return appErrorResponse(result.error)
			await this.persist()
			await this.syncRegistry()
			this.bumpRevision()
			return Response.json({ ok: true })
		}

		if (url.pathname === "/snapshot") {
			if (!this.gameState) return Response.json({ error: "Room not found" }, { status: 404 })
			return Response.json(toPublicState(this.gameState))
		}

		return new Response("Not found", { status: 404 })
	}

	async onConnect(
		connection: Connection<GameConnectionState>,
		ctx: ConnectionContext,
	): Promise<void> {
		if (!this.gameState) {
			await this.load()
		}
		if (!this.gameState) {
			connection.close(4004, "Room not found")
			return
		}

		const url = new URL(ctx.request.url)
		const userId = url.searchParams.get("userId") ?? ""
		const displayName = url.searchParams.get("displayName") ?? "Player"
		if (!this.gameState.players.some(p => p.userId === userId)) {
			const joinResult = this.joinRoom(userId, displayName)
			if (Result.isError(joinResult)) {
				connection.close(4003, "Cannot join room")
				return
			}
			await this.persist()
		}

		connection.setState({ userId, displayName })
		await this.markPlayerConnected(userId)
		this.bumpRevision()
	}

	async onClose(connection: Connection<GameConnectionState>): Promise<void> {
		if (!this.gameState) return

		const userId = connection.state?.userId
		if (!userId) return

		if (this.isUserConnected(userId, connection.id)) return

		if (this.gameState.disconnectedUserIds.includes(userId)) return

		this.gameState = appendLog(this.gameState, { kind: "player_disconnected", userId })
		this.gameState = {
			...this.gameState,
			disconnectedUserIds: [...this.gameState.disconnectedUserIds, userId],
		}
		await this.persist()
		this.bumpRevision()

		if (this.gameState.players.some(p => p.userId === userId)) {
			await this.notifyUserSession(userId, "room_disconnected", {
				roomId: this.gameState.roomId,
				roomName: this.gameState.name,
			})
		}
	}

	async alarm(): Promise<void> {
		await super.alarm()
		if (!this.gameState) {
			await this.load()
		}
		if (!this.gameState) return

		const now = Date.now()
		let changed = false

		const tradeBefore = this.gameState.activeTradeOffers.length
		this.gameState = processExpiredTradeOffers(this.gameState, now)
		if (this.gameState.activeTradeOffers.length !== tradeBefore) {
			changed = true
		}

		const turnDeadline = getTurnTimerDeadline(this.gameState)
		if (turnDeadline != null && turnDeadline <= now) {
			for (let step = 0; step < 12; step++) {
				const deadline = getTurnTimerDeadline(this.gameState)
				if (!deadline || deadline > now) break

				const action = autoTurnAction(this.gameState)
				if (!action) break

				const playerId = autoTurnActionPlayerId(this.gameState, action)
				if (!playerId) break

				const result = applyAction(this.gameState, action, playerId)
				if (Result.isError(result)) break

				this.gameState = this.ensureStateShape(result.value)
				changed = true
			}
		}

		if (changed) {
			await this.persist()
			if (this.gameState.phase === "lobby") await this.syncRegistry()
			this.bumpRevision()
		}

		await syncRoomAlarms(this.ctx.storage, this.gameState)
	}

	@callable()
	getRoomView(): RoomView {
		const userId = connectionUserId()
		if (!this.gameState || !userId) {
			throwRpcError(new RoomNotFoundError({ roomId: "unknown" }))
		}
		return {
			public: toPublicState(this.gameState, userId),
			private: toPlayerPrivateState(this.gameState, userId),
		}
	}

	@callable()
	async applyGameAction(action: GameAction): Promise<RoomView> {
		const userId = connectionUserId()
		if (!userId) {
			throwRpcError(new NotAuthenticatedError({ message: "Not connected" }))
		}

		const now = Date.now()
		const last = this.lastActionAt.get(userId) ?? 0
		if (now - last < RATE_LIMIT_MS && action.type !== "heartbeat") {
			throwRpcError(new RateLimitError({ message: "Too many actions" }))
		}
		this.lastActionAt.set(userId, now)

		if (action.type === "heartbeat") {
			return this.getRoomView()
		}

		if (!this.gameState) {
			throwRpcError(new RoomNotFoundError({ roomId: "unknown" }))
		}

		const { type: actionType, ...actionPayload } = action
		const parsed = parseGameAction(actionType, actionPayload, this.gameState.phase)
		if (Result.isError(parsed)) {
			throwRpcError(parsed.error)
		}

		if (parsed.value.type === "invite_friend") {
			if (this.env.USER_SESSION) {
				const session = await getAgentByName(this.env.USER_SESSION, parsed.value.friendId)
				await session.notify({
					type: "room_invite",
					payload: {
						fromUserId: userId,
						roomId: this.gameState.roomId,
						roomName: this.gameState.name,
					},
				})
			}
			return this.getRoomView()
		}

		const result = applyAction(this.gameState, parsed.value, userId)
		if (Result.isError(result)) {
			throwRpcError(result.error)
		}

		this.gameState = this.ensureStateShape(result.value)
		await this.processTradeExpiries()
		await this.persist()
		await syncRoomAlarms(this.ctx.storage, this.gameState)
		if (this.shouldSyncRegistry(parsed.value.type)) await this.syncRegistry()

		if (parsed.value.type === "kick_player" && this.gameState) {
			await this.notifyUserSession(parsed.value.playerId, "room_kicked", {
				roomId: this.gameState.roomId,
			})
		}

		this.bumpRevision()
		return this.getRoomView()
	}

	private bumpRevision(): void {
		this.setState({ revision: this.state.revision + 1 })
	}

	private isUserConnected(userId: string, exceptConnectionId?: string): boolean {
		for (const conn of this.getConnections<GameConnectionState>()) {
			if (exceptConnectionId && conn.id === exceptConnectionId) continue
			if (conn.state?.userId === userId) return true
		}
		return false
	}

	private async markPlayerConnected(userId: string): Promise<void> {
		if (!this.gameState) return
		const wasDisconnected = this.gameState.disconnectedUserIds.includes(userId)
		if (!wasDisconnected) return
		this.gameState = appendLog(this.gameState, { kind: "player_reconnected", userId })
		this.gameState = {
			...this.gameState,
			disconnectedUserIds: this.gameState.disconnectedUserIds.filter(id => id !== userId),
		}
		await this.persist()
		await this.notifyUserSession(userId, "room_reconnected", { roomId: this.gameState.roomId })
	}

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

	private async processTradeExpiries() {
		if (!this.gameState) return
		const before = this.gameState.activeTradeOffers.length
		this.gameState = processExpiredTradeOffers(this.gameState, Date.now())
		if (this.gameState.activeTradeOffers.length !== before) {
			await this.persist()
		}
		await syncRoomAlarms(this.ctx.storage, this.gameState)
	}

	private joinRoom(
		userId: string,
		displayName: string,
	): Result<void, RoomFullError | RoomNotFoundError> {
		if (!this.gameState) {
			return Result.err(new RoomNotFoundError({ roomId: "unknown" }))
		}
		if (this.gameState.players.some(p => p.userId === userId)) {
			return Result.ok(undefined)
		}
		if (this.gameState.players.length >= MAX_PLAYERS) {
			return Result.err(
				new RoomFullError({
					roomId: this.gameState.roomId,
					maxPlayers: MAX_PLAYERS,
				}),
			)
		}
		if (this.gameState.phase !== "lobby") {
			return Result.err(
				new RoomFullError({
					roomId: this.gameState.roomId,
					maxPlayers: MAX_PLAYERS,
				}),
			)
		}
		const color = PLAYER_COLORS[this.gameState.players.length] ?? "#888"
		this.gameState = {
			...this.gameState,
			players: [
				...this.gameState.players,
				{ userId, displayName, isHost: false, ready: false, color },
			],
		}
		return Result.ok(undefined)
	}

	private shouldSyncRegistry(actionType: GameAction["type"]): boolean {
		if (!this.gameState) return false
		if (this.gameState.phase === "lobby") return true
		return (
			actionType === "start_game" || actionType === "set_visibility" || actionType === "kick_player"
		)
	}

	private async persist() {
		if (this.gameState) {
			await this.ctx.storage.put("gameState", this.gameState)
		}
	}

	private async load() {
		const raw = (await this.ctx.storage.get<GameState>("gameState")) ?? null
		this.gameState = raw ? this.ensureStateShape(raw) : null
		if (this.gameState) await syncRoomAlarms(this.ctx.storage, this.gameState)
	}

	private async notifyUserSession(
		userId: string,
		type: "room_disconnected" | "room_reconnected" | "room_kicked",
		payload: { roomId: string; roomName?: string },
	) {
		if (!this.env.USER_SESSION) return
		const session = await getAgentByName(this.env.USER_SESSION, userId)
		await session.notify(
			type === "room_disconnected"
				? { type, payload: { roomId: payload.roomId, roomName: payload.roomName ?? "" } }
				: { type, payload: { roomId: payload.roomId } },
		)
	}

	private async syncRegistry() {
		if (!this.gameState || !this.env.LOBBY_REGISTRY) return
		const registry = await getAgentByName(this.env.LOBBY_REGISTRY, "global")
		if (this.gameState.isPublic && this.gameState.phase === "lobby") {
			await registry.registerRoom({
				roomId: this.gameState.roomId,
				name: this.gameState.name,
				hostName: this.gameState.players.find(p => p.isHost)?.displayName ?? "",
				playerCount: this.gameState.players.length,
				maxPlayers: MAX_PLAYERS,
				settings: this.gameState.settings,
			})
		} else {
			await registry.unregisterRoom(this.gameState.roomId)
		}
	}
}
