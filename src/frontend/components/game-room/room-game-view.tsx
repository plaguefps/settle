import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { AudioProvider } from "@/frontend/audio/audio-provider"
import { RoomPlayingView } from "@/frontend/components/game-room/room-playing-view"
import { RoomSetupView } from "@/frontend/components/game-room/room-setup-view"
import { RoomViewerStateProvider } from "@/frontend/components/game-room/room-viewer-state-context"
import { AnchorRegistryProvider } from "@/frontend/game-animation/anchor-registry"

type RoomGameViewProps = {
	userId: UserId
	publicState: GamePublicState | null
	privateState: PlayerPrivateState | null
	sendAction: (action: GameAction) => void
}

/** In-game room UI: routes setup vs playing; each phase owns its board hook. */
export function RoomGameView({ userId, publicState, privateState, sendAction }: RoomGameViewProps) {
	const phase = publicState?.phase ?? "setup"
	const shared = { userId, publicState, sendAction }

	return (
		<AnchorRegistryProvider>
			<RoomViewerStateProvider
				publicState={publicState}
				privateState={privateState}
				viewerUserId={userId}
			>
				<AudioProvider>
					{phase === "setup" ? <RoomSetupView {...shared} /> : <RoomPlayingView {...shared} />}
				</AudioProvider>
			</RoomViewerStateProvider>
		</AnchorRegistryProvider>
	)
}
