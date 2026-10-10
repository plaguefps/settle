import type { PlayActionError, RpcDomainError } from "@/shared/rpc/errors"
import { isPlayActionHintError, RpcSystemError } from "@/shared/rpc/errors"

export type RpcErrorPresentation = "hint" | "toast"

export function isUserActionError(error: PlayActionError): boolean {
	return isPlayActionHintError(error._tag)
}

export function getErrorPresentation(error: PlayActionError): RpcErrorPresentation {
	return isUserActionError(error) ? "hint" : "toast"
}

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

export function formatThrownError(error: unknown): string {
	if (error && typeof error === "object" && "_tag" in error) {
		return formatRpcError(error as RpcDomainError)
	}
	if (error instanceof Error) {
		return error.message
	}
	return "An error occurred"
}
