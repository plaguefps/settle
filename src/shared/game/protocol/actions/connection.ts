import * as S from "effect/Schema"

export const ConnectionActionSchemas = [
	S.Struct({ type: S.Literal("heartbeat") }),
	S.Struct({ type: S.Literal("reconnect"), token: S.String }),
] as const
