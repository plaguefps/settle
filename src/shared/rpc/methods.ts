import type { PlayActionError } from "@/shared/rpc/errors"
import * as S from "effect/Schema"
import { LobbyRpcErrorSchema, PlayActionErrorSchema } from "@/shared/rpc/errors"
import { decodeRpcResult, type RpcResult, type RpcWirePayload } from "@/shared/rpc/result"

export const ViewerSnapshotSchema = S.Struct({
	publicState: S.Unknown,
	privateState: S.Unknown,
})

export type PlayActionRpcWire = RpcWirePayload<typeof S.Void, typeof PlayActionErrorSchema>
export type LobbyVoidRpcWire = RpcWirePayload<typeof S.Void, typeof LobbyRpcErrorSchema>
export type ViewerSnapshotRpcWire = RpcWirePayload<
	typeof ViewerSnapshotSchema,
	typeof LobbyRpcErrorSchema
>

/** Decodes a {@link GameRoom.playAction} RPC payload. */
export function decodePlayActionResult(wire: unknown): RpcResult<void, PlayActionError> | null {
	return decodeRpcResult(S.Void, PlayActionErrorSchema, wire) as RpcResult<
		void,
		PlayActionError
	> | null
}
