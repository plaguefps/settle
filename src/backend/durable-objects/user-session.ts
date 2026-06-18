import type { UserSessionState } from "@/shared/game/protocol/agent-state"
import type { Connection, ConnectionContext } from "agents"
import { Agent } from "agents"
import { Effect, Option } from "effect"
import * as S from "effect/Schema"
import {
	type NotifyBody,
	type PendingReconnectRoom,
	PendingReconnectRoomSchema,
} from "@/shared/game/protocol"

const decodePendingReconnectRoom = S.decodeUnknownEffect(PendingReconnectRoomSchema)

type SessionConnectionState = {
	userId: string
	displayName: string
}

/** Per-user session agent for reconnect notifications across tabs. */
export class UserSession extends Agent<Env, UserSessionState> {
	override initialState: UserSessionState = { pendingRoom: null }

	private readonly pendingReconnectStorageKey = "pendingReconnectRoom:v1"

	override async onStart() {
		const pending = await Effect.runPromise(this.getPendingReconnectRoom())
		if (Option.isSome(pending)) {
			this.setState({ pendingRoom: pending.value })
		}
	}

	async notify(body: NotifyBody) {
		await Effect.gen({ self: this }, function* () {
			switch (body.type) {
				case "room_disconnected":
					this.setPendingReconnectRoom(body.payload)
					this.setState({ pendingRoom: body.payload })
					break
				case "room_reconnected":
				case "room_kicked":
				case "room_closed":
					yield* this.clearPendingReconnectRoom(body.payload.roomId)
					this.setState({ pendingRoom: null })
					break
			}
		}).pipe(Effect.runPromise)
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

	private getPendingReconnectRoom() {
		return Effect.gen({ self: this }, function* () {
			const raw = this.ctx.storage.kv.get(this.pendingReconnectStorageKey)
			return yield* decodePendingReconnectRoom(raw).pipe(Effect.option)
		})
	}

	private setPendingReconnectRoom(room: PendingReconnectRoom) {
		this.ctx.storage.kv.put(this.pendingReconnectStorageKey, room)
	}

	private clearPendingReconnectRoom(roomId: string) {
		return Effect.gen({ self: this }, function* () {
			const pending = yield* this.getPendingReconnectRoom()
			if (pending.valueOrUndefined?.roomId === roomId) {
				this.ctx.storage.kv.delete(this.pendingReconnectStorageKey)
			}
		})
	}
}
