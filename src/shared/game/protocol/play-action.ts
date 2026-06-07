import * as S from "effect/Schema"

/** RPC error payload when {@link GameRoom.playAction} rejects an action. */
export const PlayActionErrorSchema = S.Struct({
	message: S.String,
})
export type PlayActionError = typeof PlayActionErrorSchema.Type

export function isPlayActionError(result: unknown): result is PlayActionError {
	return S.is(PlayActionErrorSchema)(result)
}
