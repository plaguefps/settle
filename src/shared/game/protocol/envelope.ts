import { Exit } from "effect"
import * as S from "effect/Schema"
import { RequestIdSchema, type RequestId } from "@/shared/types/ids"

export { RequestIdSchema }
export type { RequestId }

/** Wire format for every WebSocket frame (versioned envelope). */
export const MessagePayloadSchema = S.Struct({
	v: S.Literal(1),
	type: S.Literals(["action", "event", "error"]),
	name: S.String,
	payload: S.Unknown,
	requestId: RequestIdSchema.pipe(S.optionalKey),
})

/** Parsed {@link MessagePayloadSchema}. */
export type MessageEnvelope = typeof MessagePayloadSchema.Type

/** Builds a version-1 {@link MessageEnvelope} for outbound WebSocket frames. */
export function createEnvelope(
	type: MessageEnvelope["type"],
	name: string,
	payload: unknown,
	requestId?: RequestId,
): MessageEnvelope {
	return {
		v: 1,
		type,
		name,
		payload,
		requestId,
	}
}

/** Validates a raw JSON string into a valid JSON object. */
export const decodeJSON = S.decodeUnknownExit(S.UnknownFromJsonString)

/** Parses and validates a raw WebSocket text frame */
export const decodeMessage = S.decodeUnknownExit(MessagePayloadSchema)

/** Parses a raw WebSocket text frame into a validated envelope. */
export function parseMessage(text: string): MessageEnvelope | null {
	const jsonExit = decodeJSON(text)
	if (Exit.isFailure(jsonExit)) return null
	const msgExit = decodeMessage(jsonExit.value)
	if (Exit.isFailure(msgExit)) return null
	return msgExit.value
}
