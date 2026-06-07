import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { PlayingActionBar } from "@/frontend/components/game-room/playing/playing-controls"
import { PlayingSidePanel } from "@/frontend/components/game-room/playing/playing-side-panel"
import { RoomGameBoardShell } from "@/frontend/components/game-room/room-game-board-shell"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { canPlayDevCard } from "@/frontend/hooks/use-dev-card-flow"
import { useRoomPlayingBoard } from "@/frontend/hooks/use-room-playing-board"

type RoomPlayingViewProps = {
	roomName: string
	connected: boolean
	userId: string
	publicState: GamePublicState | null
	sendAction: (action: GameAction) => void
	errors?: ReactNode
}

/** Main game phase: build modes, dev cards, robber, and playing controls. */
export function RoomPlayingView({
	roomName,
	connected,
	userId,
	publicState,
	sendAction,
	errors,
}: RoomPlayingViewProps) {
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

	const actionBar =
		privateState && publicState ? (
			<PlayingActionBar
				publicState={publicState}
				privateState={privateState}
				userId={userId}
				canBuild={canBuild}
				buildMode={buildMode}
				onBuildModeChange={setBuildMode}
				hand={hand}
				sendAction={sendAction}
				devCardFlow={devCardFlow}
				devCardFlowActive={devCardFlowActive}
				canPlayDevCard={card =>
					publicState ? canPlayDevCard(publicState, userId, card, devCardFlowActive) : false
				}
				confirmDevCardId={confirmDevCardId}
				onDevCardClick={handleDevCardClick}
				onDevCardConfirm={handleDevCardConfirm}
				onDevCardCancel={resetDevCardFlow}
				onDevCardBankPick={handleDevCardBankPick}
				onDevCardRemovePick={handleDevCardRemovePick}
				onDevCardResourceConfirm={handleDevCardResourceConfirm}
			/>
		) : undefined

	return (
		<RoomGameBoardShell
			roomName={roomName}
			connected={connected}
			phase="playing"
			publicState={publicState}
			board={board}
			footer={actionBar}
			errors={errors}
			rightRailContent={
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
