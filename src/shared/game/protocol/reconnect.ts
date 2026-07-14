import { Exit } from "effect"
import * as S from "effect/Schema"
import { ReconnectTokenSchema, type ReconnectToken } from "@/shared/types/ids"

/** WebSocket close code when a reconnect session was superseded (reject or takeover). */
export const RECONNECT_SUPERSEDED_CLOSE_CODE = 4000

export const RECONNECT_SUPERSEDED_REASON = "Superseded"

/** Payload for the `reconnect_token` event. */
export const ReconnectTokenPayloadSchema = S.Struct({
	token: ReconnectTokenSchema,
})

export type ReconnectTokenPayload = typeof ReconnectTokenPayloadSchema.Type

const decodeReconnectTokenPayloadExit = S.decodeUnknownExit(ReconnectTokenPayloadSchema)

/** Decodes a `reconnect_token` event payload. */
export function decodeReconnectTokenPayload(payload: unknown): ReconnectToken | null {
	const exit = decodeReconnectTokenPayloadExit(payload)
	return Exit.isSuccess(exit) ? exit.value.token : null
}
