import type { ReactNode } from "react"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { ChatPanel } from "./chat-panel"
import { GameLog } from "./game-log"

type RightRailProps = {
	/** Phase-specific panels below chat (setup / playing). */
	children?: ReactNode
}

/** UI for right rail. */
export function RightRail({ children }: RightRailProps) {
	const { publicState } = useRoomViewerState()
	if (!publicState) return null

	return (
		<aside className="flex h-full min-h-0 flex-col gap-2 overflow-hidden bg-game-table-rail p-2 sm:gap-3 sm:p-3">
			<GameLog />
			<ChatPanel />
			{children}
		</aside>
	)
}
