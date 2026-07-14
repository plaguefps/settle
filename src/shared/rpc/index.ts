export {
	isPlayActionHintError,
	LobbyRpcErrorSchema,
	NoActiveSessionError,
	PlayActionErrorSchema,
	RpcDomainErrorSchema,
	RpcSystemError,
	type LobbyRpcError,
	type PlayActionError,
	type RpcDomainError,
} from "@/shared/rpc/errors"
export {
	decodePlayActionResult,
	ViewerSnapshotSchema,
	type LobbyVoidRpcWire,
	type PlayActionRpcWire,
	type ViewerSnapshotRpcWire,
} from "@/shared/rpc/methods"
export {
	asLobbyRpcError,
	decodeRpcResult,
	encodeRpcFailure,
	isRpcErr,
	isRpcOk,
	runAgentRpc,
	runAgentRpcPromise,
	RpcErrSchema,
	RpcOkSchema,
	RpcResultSchema,
	serializeRpcResult,
	unwrapRpc,
	type RpcErr,
	type RpcOk,
	type RpcResult,
	type RpcWirePayload,
} from "@/shared/rpc/result"
export {
	formatRpcError,
	formatThrownError,
	getAlreadyInAnotherRoomError,
	getErrorPresentation,
	isUserActionError,
	type RpcErrorPresentation,
} from "@/shared/rpc/presentation"
