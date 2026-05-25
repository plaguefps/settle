import type { UserSession, UserSessionSyncedState } from "@/server/durable-objects/user-session"
import { useAgent } from "agents/react"

export function useUserSession(userId: string | undefined, enabled: boolean) {
	const agent = useAgent<UserSession, UserSessionSyncedState>({
		agent: "UserSession",
		name: enabled && userId ? userId : "__none__",
	})

	if (!enabled || !userId) {
		return { pendingRoom: null, lastInvite: null }
	}

	return {
		pendingRoom: agent.state?.pendingRoom ?? null,
		lastInvite: agent.state?.lastInvite ?? null,
	}
}
