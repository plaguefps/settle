import type { ReactNode } from "react"
import { ChatPanel } from "./chat-panel"
import { GameLog } from "./game-log"
import { PlayerRail } from "./player-rail"
import type { GamePublicState } from "@/game/protocol/messages"

type RightRailProps = {
	publicState: GamePublicState
	currentPlayerId: string | null
	/** Override default playing layout (e.g. lobby panel). */
	children?: ReactNode
}

export function RightRail({
	publicState,
	currentPlayerId,
	children,
}: RightRailProps) {
	return (
		<aside className="w-72 lg:w-80 shrink-0 self-stretch flex flex-col gap-3 p-3 bg-game-rail min-h-0 overflow-hidden">
			<GameLog state={publicState} />
			<ChatPanel />
			{children}
			{publicState.playerStates.length > 0 && (
				<div className="flex-1 min-h-0 overflow-y-auto">
					<PlayerRail publicState={publicState} currentPlayerId={currentPlayerId} />
				</div>
			)}
		</aside>
	)
}
