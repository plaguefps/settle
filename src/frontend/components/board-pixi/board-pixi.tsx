import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { FlyingResource, HexHighlight } from "@/frontend/game-animation/animation-state"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { Container } from "pixi.js"
import { lazy, Suspense, useEffect, type RefObject } from "react"
import { useBoardPixiViewport } from "@/frontend/components/board-pixi/use-board-pixi-viewport"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	allIntersectionIds,
	pickEdge,
	pickHex,
	pickIntersection,
} from "@/frontend/components/board/board-pick"
import { intersectionPositions } from "@/shared/game/topology/hexes"

const BoardPixiApp = lazy(() =>
	import("@/frontend/components/board-pixi/board-pixi-app").then(m => ({
		default: m.BoardPixiApp,
	})),
)

type BoardPixiProps = {
	board: ReadonlyBoardSnapshot | null
	gameState: GamePublicState | null
	onIntersectionClick?: (id: number) => void
	onEdgeClick?: (id: number) => void
	onHexClick?: (hexId: number) => void
	highlightIntersections?: number[]
	highlightEdges?: number[]
	selectableIntersections?: number[]
	selectableEdges?: number[]
	selectableHexes?: number[]
	onStageRef?: (stage: Container | null) => void
	overlayContainerRef?: RefObject<Container | null>
	hexHighlights?: HexHighlight[]
	flyingResources?: FlyingResource[]
	onViewportReady?: (el: HTMLElement | null) => void
	onViewChange?: (view: BoardViewState) => void
	onViewportSizeChange?: (size: { width: number; height: number }) => void
}

/** PixiJS board with pan/zoom and hit testing (replaces BoardCanvas). */
export function BoardPixi({
	board,
	gameState,
	onIntersectionClick,
	onEdgeClick,
	onHexClick,
	highlightIntersections = [],
	highlightEdges = [],
	selectableIntersections,
	selectableEdges,
	selectableHexes,
	onStageRef,
	overlayContainerRef,
	hexHighlights,
	flyingResources,
	onViewportReady,
	onViewChange,
	onViewportSizeChange,
}: BoardPixiProps) {
	const {
		viewportRef,
		viewportSize,
		view,
		resetView,
		handleWheel,
		handlePointerDown,
		handlePointerMove,
		handlePointerUp,
		handlePointerCancel,
		boardPointFromClient,
	} = useBoardPixiViewport()

	useEffect(() => {
		onViewportReady?.(viewportRef.current)
	}, [onViewportReady, viewportRef])

	useEffect(() => {
		onViewChange?.(view)
	}, [view, onViewChange])

	useEffect(() => {
		onViewportSizeChange?.(viewportSize)
	}, [viewportSize, onViewportSizeChange])

	const runPickAtClient = (clientX: number, clientY: number) => {
		if (!board || viewportSize.width <= 0) return
		const pt = boardPointFromClient(clientX, clientY)
		if (!pt) return
		const { x, y } = pt
		const positions = intersectionPositions(BOARD_HEX_SIZE)

		if (selectableHexes && selectableHexes.length > 0 && onHexClick) {
			const hexId = pickHex(x, y, BOARD_HEX_SIZE, selectableHexes)
			if (hexId >= 0) {
				onHexClick(hexId)
				return
			}
		}

		const edgePickList = selectableEdges ?? (highlightEdges.length > 0 ? highlightEdges : null)
		if (edgePickList && edgePickList.length > 0 && onEdgeClick) {
			const edgeId = pickEdge(x, y, positions, edgePickList)
			if (edgeId >= 0) {
				onEdgeClick(edgeId)
				return
			}
		}

		if (onIntersectionClick) {
			const intPickList =
				selectableIntersections ??
				(highlightIntersections.length > 0 ? highlightIntersections : null)
			const candidates = intPickList ?? allIntersectionIds()
			const intersectionId = pickIntersection(x, y, positions, candidates)
			if (intersectionId >= 0) onIntersectionClick(intersectionId)
		}
	}

	const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
		const pending = handlePointerUp(e)
		if (pending) runPickAtClient(pending.clientX, pending.clientY)
	}

	return (
		<div
			ref={viewportRef}
			className="relative h-full min-h-0 w-full min-w-0 touch-none"
			onWheel={handleWheel}
			onPointerDown={handlePointerDown}
			onPointerMove={handlePointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={handlePointerCancel}
			onDoubleClick={resetView}
		>
			{board && (
				<Suspense fallback={null}>
					<BoardPixiApp
						viewportRef={viewportRef}
						viewportWidth={viewportSize.width}
						viewportHeight={viewportSize.height}
						view={view}
						board={board}
						gameState={gameState}
						highlightIntersections={highlightIntersections}
						highlightEdges={highlightEdges}
						selectableHexes={selectableHexes}
						selectableEdges={selectableEdges}
						selectableIntersections={selectableIntersections}
						onStageRef={onStageRef}
						overlayContainerRef={overlayContainerRef}
						hexHighlights={hexHighlights}
						flyingResources={flyingResources}
					/>
				</Suspense>
			)}
		</div>
	)
}
