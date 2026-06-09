import type { BoardPixiAppProps } from "@/frontend/components/board-pixi/board-pixi-props"
import { Application } from "@pixi/react"
import { BoardPixiScene } from "@/frontend/components/board-pixi/board-pixi-scene"
import { ensurePixiExtended } from "@/frontend/components/board-pixi/pixi-extend"
import { useBoardAssets } from "@/frontend/components/board/use-board-assets"
import { usePlacementPopController } from "@/frontend/components/board/use-placement-pop"
import { AnimationOverlay } from "@/frontend/game-animation/animation-overlay"

ensurePixiExtended()

/** Pixi Application subtree (must be client-only). */
export function BoardPixiApp({
	viewportRef,
	viewportWidth,
	viewportHeight,
	view,
	board,
	gameState,
	selectable,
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
				selectable={selectable}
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
