import type {
	NotifyBody,
	PendingReconnectRoom,
	RoomInviteNotifyPayload,
} from "@/game/protocol/messages"
import type { Env } from "cloudflare:workers"
import { Agent } from "agents"

export type UserSessionSyncedState = {
	revision: number
	pendingRoom: PendingReconnectRoom | null
	lastInvite: RoomInviteNotifyPayload | null
}

export class UserSession extends Agent<Env, UserSessionSyncedState> {
	initialState: UserSessionSyncedState = {
		revision: 0,
		pendingRoom: null,
		lastInvite: null,
	}

	shouldConnectionBeReadonly(): boolean {
		return true
	}

	async onConnect(
		connection: import("agents").Connection,
		ctx: import("agents").ConnectionContext,
	): Promise<void> {
		const url = new URL(ctx.request.url)
		connection.setState({
			userId: url.searchParams.get("userId") ?? "",
			displayName: url.searchParams.get("displayName") ?? "Player",
		})
	}

	async notify(body: NotifyBody): Promise<void> {
		if (body.type === "room_disconnected") {
			this.bumpState({ pendingRoom: body.payload, lastInvite: this.state.lastInvite })
			return
		}

		if (body.type === "room_reconnected" || body.type === "room_kicked") {
			const pendingRoom =
				this.state.pendingRoom?.roomId === body.payload.roomId ? null : this.state.pendingRoom
			this.bumpState({ pendingRoom, lastInvite: this.state.lastInvite })
			return
		}

		if (body.type === "room_invite") {
			this.bumpState({ pendingRoom: this.state.pendingRoom, lastInvite: body.payload })
		}
	}

	private bumpState(partial: Pick<UserSessionSyncedState, "pendingRoom" | "lastInvite">): void {
		this.setState({
			...this.state,
			...partial,
			revision: this.state.revision + 1,
		})
	}
}
