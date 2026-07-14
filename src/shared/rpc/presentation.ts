import type { PlayActionError, RpcDomainError } from "@/shared/rpc/errors"
import type { RoomId } from "@/shared/types/ids"
import { Exit } from "effect"
import * as S from "effect/Schema"
import { AlreadyInAnotherRoomError } from "@/shared/errors/lobby"
import { isPlayActionHintError, RpcSystemError } from "@/shared/rpc/errors"

/** How a decoded RPC error should be presented in the UI. */
export type RpcErrorPresentation = "hint" | "toast"

const decodeAlreadyInAnotherRoomError = S.decodeUnknownExit(AlreadyInAnotherRoomError)

/** Whether a play-action RPC error reflects an expected invalid player action. */
export function isUserActionError(error: PlayActionError): boolean {
	return isPlayActionHintError(error._tag)
}

/** Chooses inline hint vs toast for a decoded play-action error. */
export function getErrorPresentation(error: PlayActionError): RpcErrorPresentation {
	return isUserActionError(error) ? "hint" : "toast"
}

/** User-facing message for a decoded RPC error. */
export function formatRpcError(
	error: RpcDomainError | RpcSystemError | { message?: string },
): string {
	if ("_tag" in error && typeof error._tag === "string") {
		if (error._tag === "RpcSystemError") return error.message
		if ("message" in error && typeof error.message === "string" && error.message.length > 0) {
			return error.message
		}
	}

	if ("message" in error && typeof error.message === "string" && error.message.length > 0) {
		return error.message
	}

	return "An error occurred"
}

/** Formats an unknown thrown value for toast display. */
export function formatThrownError(error: unknown): string {
	if (error && typeof error === "object" && "_tag" in error) {
		return formatRpcError(error as RpcDomainError)
	}
	if (error instanceof Error) {
		return error.message
	}
	return "An error occurred"
}

/** Narrows a thrown value to {@link AlreadyInAnotherRoomError} fields when present. */
export function getAlreadyInAnotherRoomError(
	error: unknown,
): { roomId: RoomId; roomName: string } | null {
	const exit = decodeAlreadyInAnotherRoomError(error)
	if (!Exit.isSuccess(exit)) return null
	return { roomId: exit.value.roomId, roomName: exit.value.roomName }
}
