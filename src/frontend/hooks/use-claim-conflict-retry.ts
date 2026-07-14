import type { ClaimMode } from "@/shared/game/protocol"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useState } from "react"
import { useOnChange } from "@/frontend/hooks/use-on-change"
import {
	presentAlreadyInRoomConflict,
	stayInConflictRoom,
} from "@/frontend/lib/already-in-room-toast"

/**
 * Stay/Override conflict presentation shared by create-room and join bootstrap.
 * `hadOverride` is true after Override was already attempted for this attempt.
 */
export function usePresentClaimConflict() {
	const navigate = useNavigate()
	return useCallback(
		(error: unknown, hadOverride: boolean, onOverride: () => void): boolean =>
			presentAlreadyInRoomConflict(error, hadOverride, {
				onStay: conflict => stayInConflictRoom(navigate, conflict),
				onOverride,
			}),
		[navigate],
	)
}

/**
 * Claim-mode state machine for join bootstrap: exclusive → Override sets override.
 * Resets to exclusive when `resetKey` changes (e.g. roomId).
 */
export function useClaimConflictMode(resetKey: string) {
	const [mode, setMode] = useState<ClaimMode>("exclusive")
	const presentConflict = usePresentClaimConflict()

	useOnChange(resetKey, () => {
		setMode("exclusive")
	})

	const presentClaimConflict = useCallback(
		(error: unknown, onBeforeOverride?: () => void): boolean =>
			presentConflict(error, mode === "override", () => {
				onBeforeOverride?.()
				setMode("override")
			}),
		[mode, presentConflict],
	)

	return { mode, presentClaimConflict }
}
