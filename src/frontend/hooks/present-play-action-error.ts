import type { SendActionResult } from "@/frontend/hooks/send-action-result"
import { RpcSystemError, type PlayActionError } from "@/shared/rpc/errors"
import { formatRpcError, getErrorPresentation } from "@/shared/rpc/presentation"

type PlayActionFeedback = {
	readonly setLastError: (message: string | null) => void
	readonly showActionHint: (message: string) => void
}

export function failRpcSystem(message: string, feedback: PlayActionFeedback): SendActionResult {
	feedback.setLastError(message)
	return { ok: false, error: new RpcSystemError({ message }) }
}

export function presentPlayActionError(
	error: PlayActionError,
	feedback: PlayActionFeedback,
): SendActionResult {
	const message = formatRpcError(error)
	if (getErrorPresentation(error) === "hint") {
		feedback.showActionHint(message)
	} else {
		feedback.setLastError(message)
	}
	return { ok: false, error }
}
