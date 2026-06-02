import { Effect, Schema } from "effect"
import { createEnvelope, type MessageEnvelope, type RequestId } from "@/game/protocol/messages"

class WebSocketSendError extends Schema.TaggedErrorClass<WebSocketSendError>()(
	"WebSocketSendError",
	{
		cause: Schema.Unknown,
	},
) {}

class WebSocketCloseError extends Schema.TaggedErrorClass<WebSocketCloseError>()(
	"WebSocketCloseError",
	{
		cause: Schema.Unknown,
	},
) {}

/** Sends a WebSocket frame without throwing on send failure. */
export function wsSend(ws: WebSocket, envelope: MessageEnvelope): Effect.Effect<void> {
	return Effect.try({
		try: () => ws.send(JSON.stringify(envelope)),
		catch: cause => new WebSocketSendError({ cause }),
	}).pipe(
		Effect.tapError(cause => Effect.logError(cause)),
		Effect.ignore,
	)
}

/** Sends a typed envelope over a WebSocket. */
export function wsSendEnvelope(
	ws: WebSocket,
	type: MessageEnvelope["type"],
	name: string,
	payload: unknown,
	requestId?: RequestId,
): Effect.Effect<void> {
	return wsSend(ws, createEnvelope(type, name, payload, requestId))
}

/** Sends a domain error envelope tied to a client action request. */
export function wsSendDomainError(
	ws: WebSocket,
	error: { readonly _tag: string; readonly message: string },
	requestId?: RequestId,
): Effect.Effect<void> {
	return wsSendEnvelope(ws, "error", "domain", error, requestId)
}

/** Closes a WebSocket without throwing. */
export function wsClose(ws: WebSocket, code?: number, reason?: string): Effect.Effect<void> {
	return Effect.try({
		try: () => ws.close(code, reason),
		catch: cause => new WebSocketCloseError({ cause }),
	}).pipe(
		Effect.tapError(cause => Effect.logError(cause)),
		Effect.ignore,
	)
}
