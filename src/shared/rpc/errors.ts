import * as S from "effect/Schema"
import {
	BoardGenerationError,
	InsufficientPiecesError,
	InsufficientResourcesError,
	InvalidActionError,
	NotYourTurnError,
	WrongPhaseError,
} from "@/shared/errors/game"
import {
	AlreadyInAnotherRoomError,
	InvalidSettingsError,
	MinPlayersError,
	NotHostError,
	NotReadyError,
	PlayerBannedFromRoomError,
	RoomFullError,
	RoomNotFoundError,
	RoomNotJoinableError,
	StartGameError,
} from "@/shared/errors/lobby"

/** Fallback when a defect or unrecognized failure crosses the RPC boundary. */
export class RpcSystemError extends S.TaggedErrorClass<RpcSystemError>()("RpcSystemError", {
	message: S.String,
}) {}

/** WebSocket session is missing or disconnected during a client RPC call. */
export class NoActiveSessionError extends S.TaggedErrorClass<NoActiveSessionError>()(
	"NoActiveSessionError",
	{
		action: S.String,
		phase: S.String,
	},
) {
	override get message() {
		return "No active session"
	}
}

const playActionErrorMembers = [
	InvalidActionError,
	WrongPhaseError,
	NotYourTurnError,
	InsufficientResourcesError,
	InsufficientPiecesError,
	NotHostError,
	StartGameError,
	NotReadyError,
	MinPlayersError,
	InvalidSettingsError,
	NoActiveSessionError,
	BoardGenerationError,
	RpcSystemError,
] as const

const lobbyRpcErrorMembers = [
	RoomNotFoundError,
	RoomFullError,
	RoomNotJoinableError,
	PlayerBannedFromRoomError,
	AlreadyInAnotherRoomError,
	RpcSystemError,
] as const

/** Merges error schema groups, deduping identical members (e.g. shared {@link RpcSystemError}). */
function unionErrorSchemas<const Groups extends readonly (readonly S.Top[])[]>(...groups: Groups) {
	const members: S.Top[] = []
	const seen = new Set<S.Top>()
	for (const group of groups) {
		for (const member of group) {
			if (!seen.has(member)) {
				seen.add(member)
				members.push(member)
			}
		}
	}
	return S.Union(members as [S.Top, S.Top, ...S.Top[]])
}

/** Errors returned by {@link GameRoom.playAction}. */
export const PlayActionErrorSchema = S.Union(playActionErrorMembers)
export type PlayActionError = typeof PlayActionErrorSchema.Type

/** Errors returned by lobby/bootstrap DO stub methods. */
export const LobbyRpcErrorSchema = S.Union(lobbyRpcErrorMembers)
export type LobbyRpcError = typeof LobbyRpcErrorSchema.Type

/** All domain errors that may cross a DO RPC boundary. */
export const RpcDomainErrorSchema = unionErrorSchemas(playActionErrorMembers, lobbyRpcErrorMembers)
export type RpcDomainError = PlayActionError | Exclude<LobbyRpcError, PlayActionError>

/** Play-action errors presented as toasts; new play-action errors default to inline hints. */
const PLAY_ACTION_TOAST_ONLY_TAGS = new Set<PlayActionError["_tag"]>([
	"NoActiveSessionError",
	"BoardGenerationError",
	"RpcSystemError",
])

/** Whether a play-action error tag should show an inline hint (vs toast). */
export function isPlayActionHintError(tag: PlayActionError["_tag"]): boolean {
	return !PLAY_ACTION_TOAST_ONLY_TAGS.has(tag)
}
