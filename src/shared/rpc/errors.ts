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

export class RpcSystemError extends S.TaggedError<RpcSystemError>()("RpcSystemError", {
	message: S.String,
}) {}

export class NoActiveSessionError extends S.TaggedError<NoActiveSessionError>()(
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
	RpcSystemError,
] as const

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

export const PlayActionErrorSchema = S.Union(playActionErrorMembers)
export type PlayActionError = typeof PlayActionErrorSchema.Type

export const LobbyRpcErrorSchema = S.Union(lobbyRpcErrorMembers)
export type LobbyRpcError = typeof LobbyRpcErrorSchema.Type

export const RpcDomainErrorSchema = unionErrorSchemas(playActionErrorMembers, lobbyRpcErrorMembers)
export type RpcDomainError = PlayActionError | Exclude<LobbyRpcError, PlayActionError>

const PLAY_ACTION_TOAST_ONLY_TAGS = new Set<PlayActionError["_tag"]>([
	"NoActiveSessionError",
	"BoardGenerationError",
	"RpcSystemError",
])

export function isPlayActionHintError(tag: PlayActionError["_tag"]): boolean {
	return !PLAY_ACTION_TOAST_ONLY_TAGS.has(tag)
}
