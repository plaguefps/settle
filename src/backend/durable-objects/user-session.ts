import type { UserSessionState } from "@/shared/game/protocol/agent-state"
import type { Connection, ConnectionContext } from "agents"
import { Agent, getAgentByName } from "agents"
import { Effect, Option, Schema } from "effect"
import * as S from "effect/Schema"
import { resolveClaimRoom } from "@/backend/durable-objects/active-room-claim"
import { AlreadyInAnotherRoomError } from "@/shared/errors/lobby"
import {
	type ClaimMode,
	type NotifyBody,
	type RoomRef,
	RoomRefSchema,
} from "@/shared/game/protocol"
import {
	asLobbyRpcError,
	LobbyRpcErrorSchema,
	runAgentRpcPromise,
	type LobbyVoidRpcWire,
	unwrapRpc,
} from "@/shared/rpc"
import { asUserId, type RoomId, type UserId } from "@/shared/types/ids"

const decodeRoomRef = S.decodeUnknownEffect(RoomRefSchema)

type SessionConnectionState = {
	userId: string
	displayName: string
}

export type ClaimRoomParams = {
	roomId: RoomId
	roomName: string
	mode: ClaimMode
}

export type ReleaseRoomParams = {
	roomId: RoomId
}

/** Per-user session agent for reconnect notifications and active-room membership. */
export class UserSession extends Agent<Env, UserSessionState> {
	override initialState: UserSessionState = { activeRoom: null, pendingRoom: null }

	private readonly pendingReconnectStorageKey = "pendingReconnectRoom:v1"
	private readonly activeRoomStorageKey = "activeRoom:v1"

	override async onStart() {
		const [pending, active] = await Effect.all(
			[this.getPendingReconnectRoom(), this.getActiveRoom()],
			{ concurrency: 2 },
		).pipe(Effect.runPromise)
		this.setState({
			pendingRoom: Option.getOrNull(pending),
			activeRoom: Option.getOrNull(active),
		})
	}

	async notify(body: NotifyBody) {
		await Effect.gen({ self: this }, function* () {
			switch (body.type) {
				case "room_disconnected":
					this.setPendingReconnectRoom(body.payload)
					this.setState({ ...this.state, pendingRoom: body.payload })
					break
				case "room_reconnected":
				case "room_kicked":
				case "room_closed":
					yield* this.clearPendingReconnectRoom(body.payload.roomId)
					this.setState({ ...this.state, pendingRoom: null })
					break
				default: {
					const _exhaustive: never = body
					return _exhaustive
				}
			}
		}).pipe(Effect.runPromise)
	}

	/** Claims membership in a room; optionally force-leaves another active room first. */
	async claimRoom(params: ClaimRoomParams): Promise<LobbyVoidRpcWire> {
		return runAgentRpcPromise(
			Schema.Void,
			LobbyRpcErrorSchema,
			this.claimRoomEffect(params).pipe(Effect.tapCause(cause => Effect.logError(cause))),
		)
	}

	/** Clears active-room membership when it matches `roomId`. */
	async releaseRoom(params: ReleaseRoomParams): Promise<LobbyVoidRpcWire> {
		return runAgentRpcPromise(
			Schema.Void,
			LobbyRpcErrorSchema,
			this.releaseRoomEffect(params.roomId).pipe(Effect.tapCause(cause => Effect.logError(cause))),
		)
	}

	override onConnect(connection: Connection<SessionConnectionState>, ctx: ConnectionContext) {
		const url = new URL(ctx.request.url)
		const userId = url.searchParams.get("userId") ?? ""
		const displayName = url.searchParams.get("displayName") ?? "Player"

		connection.setState({ userId, displayName })
		this.ctx.storage.kv.put("online", true)
	}

	override onClose(_connection: Connection) {
		if ([...this.getConnections()].length === 0) {
			this.ctx.storage.kv.put("online", false)
		}
	}

	private claimRoomEffect(params: ClaimRoomParams) {
		return Effect.gen({ self: this }, function* () {
			const activeRoom = Option.getOrNull(yield* this.getActiveRoom())
			const decision = resolveClaimRoom({
				activeRoom,
				roomId: params.roomId,
				roomName: params.roomName,
				mode: params.mode,
			})
			switch (decision.action) {
				case "keep":
					return
				case "reject":
					return yield* new AlreadyInAnotherRoomError({
						roomId: decision.activeRoom.roomId,
						roomName: decision.activeRoom.roomName,
					})
				case "set":
					break
				default: {
					const _exhaustive: never = decision
					return _exhaustive
				}
			}

			const previousActiveRoom = activeRoom
			const previousPendingRoom = this.state.pendingRoom

			// Claim the new room before force-leaving the old one so a concurrent
			// handleClose release of the old roomId cannot clear this membership.
			this.setActiveRoom(decision.activeRoom)
			this.setState({
				...this.state,
				activeRoom: decision.activeRoom,
				pendingRoom:
					decision.leaveRoomId && this.state.pendingRoom?.roomId === decision.leaveRoomId
						? null
						: this.state.pendingRoom,
			})

			if (decision.leaveRoomId) {
				yield* this.forceLeaveRoom(decision.leaveRoomId).pipe(
					Effect.tapError(() =>
						Effect.sync(() => {
							this.restoreActiveRoom(previousActiveRoom)
							this.setState({
								...this.state,
								activeRoom: previousActiveRoom,
								pendingRoom: previousPendingRoom,
							})
						}),
					),
				)
				yield* this.clearPendingReconnectRoom(decision.leaveRoomId)
			}
		})
	}

	private releaseRoomEffect(roomId: RoomId) {
		return Effect.gen({ self: this }, function* () {
			const active = yield* this.getActiveRoom()
			if (Option.getOrNull(active)?.roomId !== roomId) return
			this.ctx.storage.kv.delete(this.activeRoomStorageKey)
			this.setState({ ...this.state, activeRoom: null })
		})
	}

	private forceLeaveRoom(roomId: RoomId) {
		return Effect.gen({ self: this }, function* () {
			if (!this.env.GAME_ROOM) return
			const userId = this.sessionUserId()
			const stub = yield* Effect.promise(() => getAgentByName(this.env.GAME_ROOM, roomId))
			yield* Effect.tryPromise({
				try: () =>
					unwrapRpc(
						stub.forceLeave(userId),
						Schema.Void,
						LobbyRpcErrorSchema,
						"Failed to leave previous room",
					),
				catch: asLobbyRpcError,
			})
		})
	}

	private sessionUserId(): UserId {
		return asUserId(this.ctx.id.name ?? "")
	}

	private getPendingReconnectRoom() {
		return Effect.gen({ self: this }, function* () {
			const raw = this.ctx.storage.kv.get(this.pendingReconnectStorageKey)
			return yield* decodeRoomRef(raw).pipe(Effect.option)
		})
	}

	private getActiveRoom() {
		return Effect.gen({ self: this }, function* () {
			const raw = this.ctx.storage.kv.get(this.activeRoomStorageKey)
			return yield* decodeRoomRef(raw).pipe(Effect.option)
		})
	}

	private setPendingReconnectRoom(room: RoomRef) {
		this.ctx.storage.kv.put(this.pendingReconnectStorageKey, room)
	}

	private setActiveRoom(room: RoomRef) {
		this.ctx.storage.kv.put(this.activeRoomStorageKey, room)
	}

	private restoreActiveRoom(room: RoomRef | null) {
		if (room) {
			this.setActiveRoom(room)
			return
		}
		this.ctx.storage.kv.delete(this.activeRoomStorageKey)
	}

	private clearPendingReconnectRoom(roomId: string) {
		return Effect.gen({ self: this }, function* () {
			const pending = yield* this.getPendingReconnectRoom()
			if (Option.getOrNull(pending)?.roomId === roomId) {
				this.ctx.storage.kv.delete(this.pendingReconnectStorageKey)
			}
		})
	}
}
