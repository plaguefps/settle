import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { RoomGameBoardShell } from "@/frontend/components/game-room/room-game-board-shell"
import { SetupPanel } from "@/frontend/components/game-room/setup-panel"
import { TurnPrompt } from "@/frontend/components/game-room/turn-prompt"
import { useRoomSetupBoard } from "@/frontend/hooks/use-room-setup-board"

type RoomSetupViewProps = {
	roomName: string
	connected: boolean
	userId: string
	publicState: GamePublicState | null
	sendAction: (action: GameAction) => void
	errors?: ReactNode
}

/** Initial placement phase: board picks and setup rail. */
export function RoomSetupView({
	roomName,
	connected,
	userId,
	publicState,
	sendAction,
	errors,
}: RoomSetupViewProps) {
	const { board, setup } = useRoomSetupBoard({ publicState, userId, sendAction })
	const { isMySetupTurn, setupPendingIntersection, setupCurrentPlayerName } = setup

	const actionBar = (
		<div className="flex shrink-0 items-stretch gap-3 border-t border-white/10 px-4 py-3">
			<div className="flex flex-1 items-center justify-center rounded-lg border border-white/20 bg-card shadow-sm">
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
		</div>
	)

	return (
		<RoomGameBoardShell
			roomName={roomName}
			connected={connected}
			phase="setup"
			userId={userId}
			publicState={publicState}
			board={board}
			footer={actionBar}
			errors={errors}
			rightRailContent={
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
