import type { NotifyBody } from "../../shared/game/protocol/notifications"
import type { RuntimeContext } from "alchemy/RuntimeContext"
import type * as Effect from "effect/Effect"

/** Schemaless RPC surface of {@link UserSession}. */
export type UserSessionRpc = {
	notify: (body: NotifyBody) => Effect.Effect<void, never, RuntimeContext>
}
