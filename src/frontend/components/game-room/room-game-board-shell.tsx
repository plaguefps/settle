import type { RoomBoardBindings } from "@/frontend/hooks/room-game-board-types"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { Container } from "pixi.js"
import type { ReactNode } from "react"
import { useMemo, useRef } from "react"
import { BoardPixi } from "@/frontend/components/board-pixi/board-pixi"
import { roomBoardBindingsToPixiProps } from "@/frontend/components/board-pixi/board-pixi-props"
import { BoardArea } from "@/frontend/components/game-room/board-area"
import { useRoomViewerState } from "@/frontend/components/game-room/room-viewer-state-context"
import { GameShell } from "@/frontend/components/game-shell/game-shell"
import { DisplayHandProvider } from "@/frontend/game-animation/display-hand-context"
import { useAnimationDirector } from "@/frontend/game-animation/use-animation-director"
import { selectAnimationActionLog } from "@/shared/game/core/game-log"
import { emptyHand } from "@/shared/game/types"

type RoomGameBoardShellProps = {
	publicState: GamePublicState | null
	board: RoomBoardBindings
	bottomDock: ReactNode
	sidePanel?: ReactNode
	topLeftChrome?: ReactNode
}

/** Shared in-game layout: immersive shell, Pixi board, bottom dock. */
export function RoomGameBoardShell({
	publicState,
	board,
	bottomDock,
	sidePanel,
	topLeftChrome,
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
		actionLog: selectAnimationActionLog(publicState?.actionLog ?? [], privateState?.actionLog),
		board: publicState?.board ?? null,
		privateHand: privateState?.hand ?? null,
		viewerUserId,
	})

	const serverHand = privateState?.hand ?? emptyHand()
	const effectiveHand = displayHand?.displayHand ?? serverHand
	const boardPixiInteraction = useMemo(() => roomBoardBindingsToPixiProps(board), [board])

	return (
		<DisplayHandProvider value={{ displayHand: effectiveHand, serverHand }}>
			<GameShell
				topLeftChrome={topLeftChrome}
				sidePanel={sidePanel}
				board={
					<BoardArea>
						{publicState?.board ? (
							<BoardPixi
								board={publicState.board}
								gameState={publicState}
								{...boardPixiInteraction}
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
