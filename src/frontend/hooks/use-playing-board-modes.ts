import type { PendingBuildConfirm } from "@/frontend/hooks/room-game-board-types"
import type { Piece } from "@/shared/game/types"
import { useCallback, useState } from "react"
import { useOnChange, useResetWhenFalse } from "@/frontend/hooks/use-on-change"

/** Build/robber pick modes for the playing-phase board; resets when permissions change. */
export function usePlayingBoardModes(
	canBuild: boolean,
	canMoveRobber: boolean,
	turnKey: string | undefined,
) {
	const [buildMode, setBuildMode] = useState<Piece | null>(null)
	const [pendingBuildConfirm, setPendingBuildConfirm] = useState<PendingBuildConfirm | null>(null)
	const [robberHexPick, setRobberHexPick] = useState<number | null>(null)

	const clearBuildModes = useCallback(() => {
		setBuildMode(null)
		setPendingBuildConfirm(null)
	}, [])

	useResetWhenFalse(canBuild, clearBuildModes)
	useResetWhenFalse(canMoveRobber, () => setRobberHexPick(null))
	useOnChange(turnKey, clearBuildModes)
	useOnChange(buildMode, () => setPendingBuildConfirm(null))

	return {
		buildMode,
		setBuildMode,
		pendingBuildConfirm,
		setPendingBuildConfirm,
		robberHexPick,
		setRobberHexPick,
		clearPendingBuildConfirm: useCallback(() => setPendingBuildConfirm(null), []),
	}
}
