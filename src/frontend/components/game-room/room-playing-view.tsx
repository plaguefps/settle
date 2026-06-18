import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { EndGameModal } from "@/frontend/components/game-room/analytics/end-game-modal"
import { PlayingBottomDock } from "@/frontend/components/game-room/playing/playing-bottom-dock"
import { PlayingSidePanel } from "@/frontend/components/game-room/playing/playing-side-panel"
import { RoomGameBoardShell } from "@/frontend/components/game-room/room-game-board-shell"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { GameTopLeftChrome } from "@/frontend/components/game-shell/game-top-left-chrome"
import { useGameAnalytics } from "@/frontend/hooks/use-game-analytics"
import { useRoomPlayingBoard } from "@/frontend/hooks/use-room-playing-board"

type RoomPlayingViewProps = {
	userId: UserId
	publicState: GamePublicState | null
	sendAction: (action: GameAction) => void
}

/** Main game phase: build modes, dev cards, robber, and playing controls. */
export function RoomPlayingView({ userId, publicState, sendAction }: RoomPlayingViewProps) {
	const { privateState } = useRoomViewerState()
	const analytics = useGameAnalytics({
		publicState,
		privateState,
		viewerUserId: userId,
	})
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

	const isFinished = publicState?.phase === "finished"

	const bottomDock =
		privateState && publicState && !isFinished ? (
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
		<>
			<RoomGameBoardShell
				publicState={publicState}
				board={board}
				topLeftChrome={
					<GameTopLeftChrome
						publicState={publicState}
						viewerUserId={userId}
						analytics={analytics}
					/>
				}
				bottomDock={bottomDock}
				sidePanel={
					publicState && !isFinished ? (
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
			{publicState && isFinished ? (
				<EndGameModal
					publicState={publicState}
					userId={userId}
					analytics={analytics}
					sendAction={sendAction}
				/>
			) : null}
		</>
	)
}
