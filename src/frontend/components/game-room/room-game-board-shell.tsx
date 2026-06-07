import type { RoomBoardCanvasBindings } from "@/frontend/hooks/room-game-board-types"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { useRef } from "react"
import { GameBoardCanvas } from "@/frontend/components/board/game-board-canvas"
import { PanelAnchorRefsContext } from "@/frontend/components/game-room/panel-anchor-context"
import { RightRail } from "@/frontend/components/game-room/right-rail"
import { TableGameLayout } from "@/frontend/components/game-room/table-game-layout"

type RoomGameBoardShellProps = {
	roomName: string
	connected: boolean
	phase: string
	publicState: GamePublicState | null
	board: RoomBoardCanvasBindings
	footer?: ReactNode
	rightRailContent: ReactNode
	errors?: ReactNode
}

/** Shared in-game layout: tabletop board, player panels, footer action bar, event rail. */
export function RoomGameBoardShell({
	roomName,
	connected,
	phase,
	publicState,
	board,
	footer,
	rightRailContent,
	errors,
}: RoomGameBoardShellProps) {
	const panelRefs = useRef<Map<string, HTMLDivElement | null>>(new Map())

	return (
		<PanelAnchorRefsContext value={panelRefs}>
			<TableGameLayout
				roomName={roomName}
				connected={connected}
				phase={phase}
				publicState={publicState}
				errors={errors}
				footer={footer}
				rightRail={
					publicState ? (
						<RightRail>{rightRailContent}</RightRail>
					) : (
						<aside className="h-full bg-game-table-rail p-3" />
					)
				}
				board={
					publicState?.board ? (
						<GameBoardCanvas
							board={publicState.board}
							gameState={publicState}
							panelAnchorRefs={panelRefs}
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
						<div className="flex flex-1 items-center justify-center text-sm text-[oklch(0.85_0.03_75/0.7)]">
							Loading board…
						</div>
					)
				}
			/>
		</PanelAnchorRefsContext>
	)
}
