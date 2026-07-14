import {
	RECONNECT_SUPERSEDED_CLOSE_CODE,
	RECONNECT_SUPERSEDED_REASON,
} from "@/shared/game/protocol/reconnect"
import { createReconnectToken, type ReconnectToken } from "@/shared/types/ids"

export type ReconnectSessionDecision =
	| { action: "accept"; reconnectToken: ReconnectToken }
	| {
			action: "reject"
			code: typeof RECONNECT_SUPERSEDED_CLOSE_CODE
			reason: typeof RECONNECT_SUPERSEDED_REASON
	  }

export type ResolveReconnectSessionInput = {
	presentedToken: ReconnectToken | null
	/** Token on an existing live connection for this user, if any. */
	activeToken: ReconnectToken | null
	hasOtherConnections: boolean
}

/**
 * Decides whether an incoming GameRoom socket may claim a reconnect session.
 * Server always mints when establishing a new session; matching tokens reuse the active one.
 */
export function resolveReconnectSession(
	input: ResolveReconnectSessionInput,
): ReconnectSessionDecision {
	const { presentedToken, activeToken, hasOtherConnections } = input

	if (hasOtherConnections && activeToken && presentedToken !== null) {
		if (presentedToken === activeToken) {
			return { action: "accept", reconnectToken: activeToken }
		}
		return {
			action: "reject",
			code: RECONNECT_SUPERSEDED_CLOSE_CODE,
			reason: RECONNECT_SUPERSEDED_REASON,
		}
	}

	return { action: "accept", reconnectToken: createReconnectToken() }
}
