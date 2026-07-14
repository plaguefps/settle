import { createReconnectToken, type ReconnectToken } from "@/shared/types/ids"

/** WebSocket close code when a reconnect token was superseded by another session. */
export const RECONNECT_SUPERSEDED_CLOSE_CODE = 4000

export const RECONNECT_SUPERSEDED_REASON = "Superseded"

export type ReconnectSessionDecision =
	| { action: "accept"; reconnectToken: ReconnectToken; closeOthers: true }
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

	if (hasOtherConnections && activeToken) {
		if (presentedToken === activeToken) {
			return { action: "accept", reconnectToken: activeToken, closeOthers: true }
		}
		if (presentedToken !== null) {
			return {
				action: "reject",
				code: RECONNECT_SUPERSEDED_CLOSE_CODE,
				reason: RECONNECT_SUPERSEDED_REASON,
			}
		}
		return { action: "accept", reconnectToken: createReconnectToken(), closeOthers: true }
	}

	return { action: "accept", reconnectToken: createReconnectToken(), closeOthers: true }
}
