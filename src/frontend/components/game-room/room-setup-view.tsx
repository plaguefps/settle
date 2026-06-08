import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { RoomGameBoardShell } from "@/frontend/components/game-room/room-game-board-shell"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { SetupBottomDock } from "@/frontend/components/game-room/setup/setup-bottom-dock"
import { useRoomSetupBoard } from "@/frontend/hooks/use-room-setup-board"

type RoomSetupViewProps = {
	userId: string
	publicState: GamePublicState | null
	sendAction: (action: GameAction) => void
	errors?: ReactNode
}

/** Initial placement phase: board picks and setup rail. */
export function RoomSetupView({ userId, publicState, sendAction, errors }: RoomSetupViewProps) {
	const { privateState } = useRoomViewerState()
	const { board, setup } = useRoomSetupBoard({ publicState, userId, sendAction })
	const { isMySetupTurn, setupPendingIntersection } = setup

	const bottomDock = privateState ? (
		<SetupBottomDock
			userId={userId}
			hand={privateState.hand}
			productionStock={privateState.productionStock}
			isMyTurn={isMySetupTurn}
			pendingRoad={setupPendingIntersection !== null}
		/>
	) : null

	return (
		<RoomGameBoardShell
			publicState={publicState}
			board={board}
			bottomDock={bottomDock}
			errors={errors}
		/>
	)
}
