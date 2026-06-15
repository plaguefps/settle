import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { PlayingBottomDock } from "@/frontend/components/game-room/playing/playing-bottom-dock"
import { PlayingSidePanel } from "@/frontend/components/game-room/playing/playing-side-panel"
import { RoomGameBoardShell } from "@/frontend/components/game-room/room-game-board-shell"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { AudioMuteButton } from "@/frontend/components/game-shell/audio-mute-button"
import { useRoomPlayingBoard } from "@/frontend/hooks/use-room-playing-board"

type RoomPlayingViewProps = {
	userId: string
	publicState: GamePublicState | null
	sendAction: (action: GameAction) => void
}

/** Main game phase: build modes, dev cards, robber, and playing controls. */
export function RoomPlayingView({ userId, publicState, sendAction }: RoomPlayingViewProps) {
	const { privateState } = useRoomViewerState()
	const { board, playing } = useRoomPlayingBoard({
		publicState,
		privateState,
		userId,
		sendAction,
	})

	const {
		canMoveRobber,
		buildMode,
		setBuildMode,
		pendingBuildConfirm,
		clearPendingBuildConfirm,
		robberHexPick,
		setRobberHexPick,
		stealTargets,
		devCardFlow,
		devCardFlowActive,
		confirmDevCardId,
		placementPolicy,
		handleDevCardClick,
		handleDevCardConfirm,
		handleDevCardBankPick,
		handleDevCardRemovePick,
		handleDevCardResourceConfirm,
		resetDevCardFlow,
	} = playing

	const bottomDock =
		privateState && publicState ? (
			<PlayingBottomDock
				publicState={publicState}
				privateState={privateState}
				userId={userId}
				buildMode={buildMode}
				onBuildModeChange={setBuildMode}
				placementPolicy={placementPolicy}
				sendAction={sendAction}
				devCardFlow={devCardFlow}
				devCardFlowActive={devCardFlowActive}
				confirmDevCardId={confirmDevCardId}
				onDevCardClick={handleDevCardClick}
				onDevCardConfirm={handleDevCardConfirm}
				onDevCardCancel={resetDevCardFlow}
				onDevCardBankPick={handleDevCardBankPick}
				onDevCardRemovePick={handleDevCardRemovePick}
				onDevCardResourceConfirm={handleDevCardResourceConfirm}
				pendingBuildConfirm={pendingBuildConfirm}
				clearPendingBuildConfirm={clearPendingBuildConfirm}
			/>
		) : null

	return (
		<RoomGameBoardShell
			publicState={publicState}
			board={board}
			topLeftChrome={<AudioMuteButton />}
			bottomDock={bottomDock}
			sidePanel={
				publicState ? (
					<PlayingSidePanel
						publicState={publicState}
						userId={userId}
						canMoveRobber={canMoveRobber}
						robberHexPick={robberHexPick}
						stealTargets={stealTargets}
						onRobberHexPickChange={setRobberHexPick}
						sendAction={sendAction}
					/>
				) : null
			}
		/>
	)
}
