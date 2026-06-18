import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { ActionHint } from "@/frontend/components/game-room/action-hint"
import { useRoomActionFeedback } from "@/frontend/components/game-room/room-action-feedback-context"
import { RoomGameBoardShell } from "@/frontend/components/game-room/room-game-board-shell"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { SetupBottomDock } from "@/frontend/components/game-room/setup/setup-bottom-dock"
import { AudioMuteButton } from "@/frontend/components/game-shell/audio-mute-button"
import { useRoomSetupBoard } from "@/frontend/hooks/use-room-setup-board"

type RoomSetupViewProps = {
	userId: string
	publicState: GamePublicState | null
	sendAction: (action: GameAction) => void
}

/** Initial placement phase: board picks and setup rail. */
export function RoomSetupView({ userId, publicState, sendAction }: RoomSetupViewProps) {
	const { actionHint } = useRoomActionFeedback()
	const { privateState } = useRoomViewerState()
	const { board, setup } = useRoomSetupBoard({ publicState, userId, sendAction })
	const { isMySetupTurn, setupPendingIntersection } = setup

	const bottomDock = privateState ? (
		<SetupBottomDock
			userId={userId}
			productionStock={privateState.productionStock}
			isMyTurn={isMySetupTurn}
			pendingRoad={setupPendingIntersection !== null}
		/>
	) : null

	return (
		<RoomGameBoardShell
			publicState={publicState}
			board={board}
			topLeftChrome={<AudioMuteButton />}
			bottomDock={
				<>
					<ActionHint
						message={actionHint}
						className="pointer-events-none mb-2 text-center text-xs text-amber-200/80"
					/>
					{bottomDock}
				</>
			}
		/>
	)
}
