import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { createContext, useContext, type ReactNode } from "react"

type RoomViewerState = {
	publicState: GamePublicState | null
	privateState: PlayerPrivateState | null
	viewerUserId: UserId
}

const RoomViewerStateContext = createContext<RoomViewerState | null>(null)

type RoomViewerStateProviderProps = RoomViewerState & {
	children: ReactNode
}

/** Supplies viewer-specific public/private snapshots to in-game UI subtrees. */
export function RoomViewerStateProvider({
	publicState,
	privateState,
	viewerUserId,
	children,
}: RoomViewerStateProviderProps) {
	return (
		<RoomViewerStateContext.Provider value={{ publicState, privateState, viewerUserId }}>
			{children}
		</RoomViewerStateContext.Provider>
	)
}

/** Reads the current viewer's public/private game snapshots from context. */
export function useRoomViewerState(): RoomViewerState {
	const value = useContext(RoomViewerStateContext)
	if (!value) {
		throw new Error("useRoomViewerState must be used within RoomViewerStateProvider")
	}
	return value
}
