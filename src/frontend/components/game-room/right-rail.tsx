import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { ChatPanel } from "./chat-panel"
import { GameLog } from "./game-log"
import { PlayerRail } from "./player-rail"

type RightRailProps = {
	publicState: GamePublicState
	currentPlayerId: string | null
	viewerUserId: string
	/** Phase-specific panels below chat (setup / playing). */
	children?: ReactNode
}

/** UI for right rail. */
export function RightRail({
	publicState,
	currentPlayerId,
	viewerUserId,
	children,
}: RightRailProps) {
	return (
		<aside className="flex min-h-0 w-72 shrink-0 flex-col gap-3 self-stretch overflow-hidden bg-game-rail p-3 lg:w-80">
			<GameLog state={publicState} />
			<ChatPanel />
			{children}
			{publicState.playerStates.length > 0 && (
				<div className="min-h-0 flex-1 overflow-y-auto">
					<PlayerRail
						publicState={publicState}
						currentPlayerId={currentPlayerId}
						viewerUserId={viewerUserId}
					/>
				</div>
			)}
		</aside>
	)
}
