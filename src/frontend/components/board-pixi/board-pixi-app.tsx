import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { FlyingResource, HexHighlight } from "@/frontend/game-animation/animation-state"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { Container } from "pixi.js"
import type { RefObject } from "react"
import { Application } from "@pixi/react"
import { BoardPixiScene } from "@/frontend/components/board-pixi/board-pixi-scene"
import { ensurePixiExtended } from "@/frontend/components/board-pixi/pixi-extend"
import { useBoardAssets } from "@/frontend/components/board/use-board-assets"
import { usePlacementPopController } from "@/frontend/components/board/use-placement-pop"
import { AnimationOverlay } from "@/frontend/game-animation/animation-overlay"

ensurePixiExtended()

type BoardPixiAppProps = {
	viewportRef: RefObject<HTMLDivElement | null>
	viewportWidth: number
	viewportHeight: number
	view: BoardViewState
	board: ReadonlyBoardSnapshot
	gameState: GamePublicState | null
	highlightIntersections: number[]
	highlightEdges: number[]
	selectableHexes?: number[]
	selectableEdges?: number[]
	selectableIntersections?: number[]
	onStageRef?: (stage: Container | null) => void
	overlayContainerRef?: RefObject<Container | null>
	hexHighlights?: HexHighlight[]
	flyingResources?: FlyingResource[]
}

/** Pixi Application subtree (must be client-only). */
export function BoardPixiApp({
	viewportRef,
	viewportWidth,
	viewportHeight,
	view,
	board,
	gameState,
	highlightIntersections,
	highlightEdges,
	selectableHexes,
	selectableEdges,
	selectableIntersections,
	onStageRef,
	overlayContainerRef,
	hexHighlights = [],
	flyingResources = [],
}: BoardPixiAppProps) {
	const { assetsReady, buildAssets } = useBoardAssets(gameState)
	const placementPop = usePlacementPopController(gameState)

	if (viewportWidth <= 0 || viewportHeight <= 0) return null

	return (
		<Application
			resizeTo={viewportRef}
			backgroundAlpha={0}
			antialias
			resolution={Math.min(window.devicePixelRatio || 1, 2.5)}
			autoDensity
		>
			<BoardPixiScene
				view={view}
				viewportWidth={viewportWidth}
				viewportHeight={viewportHeight}
				board={board}
				gameState={gameState}
				buildAssets={buildAssets}
				assetsReady={assetsReady}
				placementPop={placementPop}
				highlightIntersections={highlightIntersections}
				highlightEdges={highlightEdges}
				selectableHexes={selectableHexes}
				selectableEdges={selectableEdges}
				selectableIntersections={selectableIntersections}
				onStageRef={onStageRef}
				overlayContainerRef={overlayContainerRef}
			/>
			{overlayContainerRef && (
				<AnimationOverlay
					overlayContainerRef={overlayContainerRef}
					hexHighlights={hexHighlights}
					flyingResources={flyingResources}
				/>
			)}
		</Application>
	)
}
