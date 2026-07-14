import { Effect, Exit } from "effect"
import * as S from "effect/Schema"
import { ReconnectTokenSchema, UserIdSchema } from "@/shared/types/ids"

/** Fallback display name when the WebSocket query omits `displayName`. */
export const DEFAULT_CONNECT_DISPLAY_NAME = "Player"

/**
 * GameRoom WebSocket query params.
 * `displayName` defaults to {@link DEFAULT_CONNECT_DISPLAY_NAME}; `token` defaults to null.
 */
export const GameRoomConnectQuerySchema = S.Struct({
	userId: UserIdSchema,
	displayName: S.String.pipe(
		S.withDecodingDefaultKey(Effect.succeed(DEFAULT_CONNECT_DISPLAY_NAME)),
	),
	token: S.NullOr(ReconnectTokenSchema).pipe(S.withDecodingDefaultTypeKey(Effect.succeed(null))),
})

export type GameRoomConnectQuery = typeof GameRoomConnectQuerySchema.Type

const decodeConnectQuery = S.decodeUnknownExit(GameRoomConnectQuerySchema)

/** Decodes GameRoom connect search params; null when `userId` is missing or invalid. */
export function decodeGameRoomConnectQuery(
	searchParams: URLSearchParams,
): GameRoomConnectQuery | null {
	const exit = decodeConnectQuery(Object.fromEntries(searchParams.entries()))
	return Exit.isSuccess(exit) ? exit.value : null
}
