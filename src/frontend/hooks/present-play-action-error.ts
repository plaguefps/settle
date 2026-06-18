import type { SendActionResult } from "@/frontend/hooks/send-action-result"
import { RpcSystemError, type PlayActionError } from "@/shared/rpc/errors"
import { formatRpcError, getErrorPresentation } from "@/shared/rpc/presentation"

type PlayActionFeedback = {
	readonly setLastError: (message: string | null) => void
	readonly showActionHint: (message: string) => void
}

/** Records a transport/system failure and returns a failed send result. */
export function failRpcSystem(message: string, feedback: PlayActionFeedback): SendActionResult {
	feedback.setLastError(message)
	return { ok: false, error: new RpcSystemError({ message }) }
}

/** Presents a decoded play-action domain error as hint or toast. */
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
