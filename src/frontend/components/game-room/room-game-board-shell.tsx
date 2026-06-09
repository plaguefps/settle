import type { RoomBoardCanvasBindings } from "@/frontend/hooks/room-game-board-types"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { Container } from "pixi.js"
import type { ReactNode } from "react"
import { useRef } from "react"
import { BoardPixi } from "@/frontend/components/board-pixi/board-pixi"
import { BoardArea } from "@/frontend/components/game-room/board-area"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { GameShell } from "@/frontend/components/game-shell/game-shell"
import { DisplayHandProvider } from "@/frontend/game-animation/display-hand-context"
import { useAnimationDirector } from "@/frontend/game-animation/use-animation-director"
import { emptyHand } from "@/shared/game/types"

type RoomGameBoardShellProps = {
	publicState: GamePublicState | null
	board: RoomBoardCanvasBindings
	bottomDock: ReactNode
	sidePanel?: ReactNode
	errors?: ReactNode
}

/** Shared in-game layout: immersive shell, Pixi board, bottom dock. */
export function RoomGameBoardShell({
	publicState,
	board,
	bottomDock,
	sidePanel,
	errors,
}: RoomGameBoardShellProps) {
	const { privateState, viewerUserId } = useRoomViewerState()
	const overlayContainerRef = useRef<Container | null>(null)

	const {
		hexHighlights,
		flyingResources,
		displayHand,
		setBoardViewport,
		setBoardView,
		setViewportSize,
	} = useAnimationDirector({
		actionLog: publicState?.actionLog ?? [],
		board: publicState?.board ?? null,
		privateHand: privateState?.hand ?? null,
		viewerUserId,
	})

	const effectiveHand = displayHand?.displayHand ?? privateState?.hand ?? emptyHand()

	return (
		<DisplayHandProvider hand={effectiveHand}>
			<GameShell
				errors={errors}
				sidePanel={sidePanel}
				board={
					<BoardArea>
						{publicState?.board ? (
							<BoardPixi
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
								pendingBuildConfirm={board.pendingBuildConfirm}
								onConfirmBuild={board.onConfirmBuild}
								playerColor={board.playerColor}
								overlayContainerRef={overlayContainerRef}
								hexHighlights={hexHighlights}
								flyingResources={flyingResources}
								onViewportReady={setBoardViewport}
								onViewChange={setBoardView}
								onViewportSizeChange={setViewportSize}
							/>
						) : (
							<div className="flex flex-1 items-center justify-center text-sm text-primary-foreground/60">
								Loading board…
							</div>
						)}
					</BoardArea>
				}
				bottomDock={bottomDock}
			/>
		</DisplayHandProvider>
	)
}
