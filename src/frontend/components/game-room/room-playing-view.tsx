import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { PlayingBottomDock } from "@/frontend/components/game-room/playing/playing-bottom-dock"
import { PlayingSidePanel } from "@/frontend/components/game-room/playing/playing-side-panel"
import { RoomGameBoardShell } from "@/frontend/components/game-room/room-game-board-shell"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { useRoomPlayingBoard } from "@/frontend/hooks/use-room-playing-board"

type RoomPlayingViewProps = {
	userId: string
	publicState: GamePublicState | null
	sendAction: (action: GameAction) => void
	errors?: ReactNode
}

/** Main game phase: build modes, dev cards, robber, and playing controls. */
export function RoomPlayingView({ userId, publicState, sendAction, errors }: RoomPlayingViewProps) {
	const { privateState } = useRoomViewerState()
	const { board, playing } = useRoomPlayingBoard({
		publicState,
		privateState,
		userId,
		sendAction,
	})

	const {
		canBuild,
		canMoveRobber,
		buildMode,
		setBuildMode,
		robberHexPick,
		setRobberHexPick,
		stealTargets,
		devCardFlow,
		devCardFlowActive,
		confirmDevCardId,
		hand,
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
				canBuild={canBuild}
				buildMode={buildMode}
				onBuildModeChange={setBuildMode}
				serverHand={hand}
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
			/>
		) : null

	return (
		<RoomGameBoardShell
			publicState={publicState}
			board={board}
			bottomDock={bottomDock}
			errors={errors}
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
