import type { MessageEnvelope } from "@/shared/game/protocol/envelope"
import { Effect, Schema } from "effect"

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

type AgentConnection = {
	send(data: string): void
	close(code?: number, reason?: string): void
}

/** Sends an envelope over an Agents SDK connection without throwing. */
export function connSend(conn: AgentConnection, envelope: MessageEnvelope) {
	return Effect.try({
		try: () => conn.send(JSON.stringify(envelope)),
		catch: cause => new WebSocketSendError({ cause }),
	}).pipe(
		Effect.tapError(cause => Effect.logError(cause)),
		Effect.ignore,
	)
}

/** Closes an Agents SDK connection without throwing. */
export function connClose(conn: AgentConnection, code?: number, reason?: string) {
	return Effect.try({
		try: () => conn.close(code, reason),
		catch: cause => new WebSocketCloseError({ cause }),
	}).pipe(
		Effect.tapError(cause => Effect.logError(cause)),
		Effect.ignore,
	)
}
