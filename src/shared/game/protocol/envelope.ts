import { Exit } from "effect"
import * as S from "effect/Schema"
import { RequestIdSchema, type RequestId } from "@/shared/types/ids"

export const MessagePayloadSchema = S.Struct({
	v: S.Literal(1),
	type: S.Literals(["action", "event", "error"]),
	name: S.String,
	payload: S.Unknown,
	requestId: RequestIdSchema.pipe(S.optionalKey),
})

export type MessageEnvelope = typeof MessagePayloadSchema.Type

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

export const decodeJSON = S.decodeUnknownExit(S.fromJsonString(S.Unknown))

export const decodeMessage = S.decodeUnknownExit(MessagePayloadSchema)

export function parseMessage(text: string): MessageEnvelope | null {
	const jsonExit = decodeJSON(text)
	if (Exit.isFailure(jsonExit)) return null
	const msgExit = decodeMessage(jsonExit.value)
	if (Exit.isFailure(msgExit)) return null
	return msgExit.value
}
