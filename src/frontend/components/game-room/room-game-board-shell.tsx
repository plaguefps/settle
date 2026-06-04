import type { RoomBoardCanvasBindings } from "@/frontend/hooks/room-game-board-types"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { BoardCanvas } from "@/frontend/components/board/board-canvas"
import { BoardArea } from "@/frontend/components/game-room/board-area"
import { GameRoomLayout } from "@/frontend/components/game-room/game-room-layout"
import { RightRail } from "@/frontend/components/game-room/right-rail"

type RoomGameBoardShellProps = {
	roomName: string
	connected: boolean
	phase: string
	userId: string
	publicState: GamePublicState | null
	board: RoomBoardCanvasBindings
	footer?: ReactNode
	rightRailContent: ReactNode
	errors?: ReactNode
}

/** Shared in-game layout: header, board canvas, footer action bar, right rail. */
export function RoomGameBoardShell({
	roomName,
	connected,
	phase,
	userId,
	publicState,
	board,
	footer,
	rightRailContent,
	errors,
}: RoomGameBoardShellProps) {
	return (
		<GameRoomLayout
			roomName={roomName}
			connected={connected}
			phase={phase}
			errors={errors}
			board={
				<BoardArea footer={footer}>
					{publicState?.board ? (
						<BoardCanvas
							board={publicState.board}
							gameState={publicState}
							onIntersectionClick={board.onIntersectionClick}
							onEdgeClick={board.onEdgeClick}
							onHexClick={board.onHexClick}
							highlightEdges={board.highlightEdges}
							highlightIntersections={board.highlightIntersections}
							selectableIntersections={board.selectableIntersections}
							selectableEdges={board.selectableEdges}
							selectableHexes={board.selectableHexes}
						/>
					) : (
						<div className="flex flex-1 items-center justify-center text-sm text-primary-foreground/60">
							Loading board…
						</div>
					)}
				</BoardArea>
			}
			rightRail={
				publicState ? (
					<RightRail
						publicState={publicState}
						currentPlayerId={publicState.currentPlayerId}
						viewerUserId={userId}
					>
						{rightRailContent}
					</RightRail>
				) : (
					<aside className="w-72 shrink-0 self-stretch bg-game-rail p-3" />
				)
			}
		/>
	)
}
