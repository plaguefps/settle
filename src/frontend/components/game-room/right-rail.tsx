import type { ReactNode } from "react"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { ScrollArea } from "@/frontend/components/ui/scroll-area"
import { ChatPanel } from "./chat-panel"
import { GameLog } from "./game-log"
import { PlayerRail } from "./player-rail"

type RightRailProps = {
	/** Phase-specific panels below chat (setup / playing). */
	children?: ReactNode
}

/** UI for right rail. */
export function RightRail({ children }: RightRailProps) {
	const { publicState } = useRoomViewerState()
	if (!publicState) return null

	return (
		<aside className="flex min-h-0 w-72 shrink-0 flex-col gap-3 self-stretch overflow-hidden bg-game-rail p-3 lg:w-80">
			<GameLog />
			<ChatPanel />
			{children}
			{publicState.playerStates.length > 0 && (
				<ScrollArea className="min-h-0 flex-1">
					<PlayerRail />
				</ScrollArea>
			)}
		</aside>
	)
}
