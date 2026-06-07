import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { RoomPlayingView } from "@/frontend/components/game-room/room-playing-view"
import { RoomSetupView } from "@/frontend/components/game-room/room-setup-view"
import { RoomViewerStateProvider } from "@/frontend/components/game-room/room-viewer-state-context"

type RoomGameViewProps = {
	roomName: string
	connected: boolean
	userId: string
	publicState: GamePublicState | null
	privateState: PlayerPrivateState | null
	sendAction: (action: GameAction) => void
	errors?: ReactNode
}

/** In-game room UI: routes setup vs playing; each phase owns its board hook. */
export function RoomGameView({
	roomName,
	connected,
	userId,
	publicState,
	privateState,
	sendAction,
	errors,
}: RoomGameViewProps) {
	const phase = publicState?.phase ?? "setup"
	const shared = { roomName, connected, userId, publicState, sendAction, errors }

	return (
		<RoomViewerStateProvider
			publicState={publicState}
			privateState={privateState}
			viewerUserId={userId}
		>
			{phase === "setup" ? <RoomSetupView {...shared} /> : <RoomPlayingView {...shared} />}
		</RoomViewerStateProvider>
	)
}
