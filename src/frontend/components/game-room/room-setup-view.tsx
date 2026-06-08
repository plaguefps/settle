import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { RoomGameBoardShell } from "@/frontend/components/game-room/room-game-board-shell"
import { SetupPanel } from "@/frontend/components/game-room/setup-panel"
import { TurnPrompt } from "@/frontend/components/game-room/turn-prompt"
import { useRoomSetupBoard } from "@/frontend/hooks/use-room-setup-board"

type RoomSetupViewProps = {
	userId: string
	publicState: GamePublicState | null
	sendAction: (action: GameAction) => void
	errors?: ReactNode
}

/** Initial placement phase: board picks and setup rail. */
export function RoomSetupView({ userId, publicState, sendAction, errors }: RoomSetupViewProps) {
	const { board, setup } = useRoomSetupBoard({ publicState, userId, sendAction })
	const { isMySetupTurn, setupPendingIntersection, setupCurrentPlayerName } = setup

	const bottomDock = (
		<div className="mx-auto flex w-full max-w-3xl items-center justify-center px-1 py-1">
			<TurnPrompt
				phase="setup"
				isMyTurn={isMySetupTurn}
				buildMode={null}
				pendingDiscard={false}
				canMoveRobber={false}
				hasRolled={false}
				setupPendingRoad={setupPendingIntersection !== null}
				setupIsMyTurn={isMySetupTurn}
				userId={userId}
				currentPlayerName={setupCurrentPlayerName}
			/>
		</div>
	)

	return (
		<RoomGameBoardShell
			publicState={publicState}
			board={board}
			bottomDock={bottomDock}
			errors={errors}
			sidePanel={
				<SetupPanel
					isMyTurn={isMySetupTurn}
					setupRound={publicState?.setupRound ?? null}
					pendingRoad={setupPendingIntersection !== null}
					currentPlayerName={setupCurrentPlayerName}
					userId={userId}
				/>
			}
		/>
	)
}
