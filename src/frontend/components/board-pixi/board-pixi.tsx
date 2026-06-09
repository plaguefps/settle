import type { BoardPixiProps } from "@/frontend/components/board-pixi/board-pixi-props"
import { lazy, Suspense, useCallback, useEffect } from "react"
import { useBoardPixiViewport } from "@/frontend/components/board-pixi/use-board-pixi-viewport"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	allIntersectionIds,
	isOverPlacementTarget,
	pickIntersection,
	pickPlacementTarget,
} from "@/frontend/components/board/board-pick"
import { PlacementConfirmTooltip } from "@/frontend/components/board/placement-confirm-tooltip"
import { intersectionPositions } from "@/shared/game/topology/hexes"

const BoardPixiApp = lazy(() =>
	import("@/frontend/components/board-pixi/board-pixi-app").then(m => ({
		default: m.BoardPixiApp,
	})),
)

/** PixiJS board with pan/zoom and hit testing (replaces BoardCanvas). */
export function BoardPixi({
	board,
	gameState,
	onIntersectionClick,
	onEdgeClick,
	onHexClick,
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
	pendingBuildConfirm,
	onConfirmBuild,
	playerColor = "currentColor",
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

		const edgePickList = selectableEdges
		const intPickList = selectableIntersections

		const placementPick = pickPlacementTarget(
			x,
			y,
			BOARD_HEX_SIZE,
			positions,
			selectableHexes,
			edgePickList,
			intPickList,
		)
		if (placementPick?.kind === "hex" && onHexClick) {
			onHexClick(placementPick.id)
			return
		}
		if (placementPick?.kind === "edge" && onEdgeClick) {
			onEdgeClick(placementPick.id)
			return
		}
		if (placementPick?.kind === "intersection" && onIntersectionClick) {
			onIntersectionClick(placementPick.id)
			return
		}

		if (onIntersectionClick && !intPickList) {
			const intersectionId = pickIntersection(x, y, positions, allIntersectionIds())
			if (intersectionId >= 0) onIntersectionClick(intersectionId)
		}
	}

	const updatePlacementCursor = useCallback(
		(clientX: number, clientY: number) => {
			const el = viewportRef.current
			if (!el || !board || el.style.cursor === "grabbing") return

			const pt = boardPointFromClient(clientX, clientY)
			if (!pt) {
				el.style.cursor = "grab"
				return
			}

			const positions = intersectionPositions(BOARD_HEX_SIZE)
			el.style.cursor = isOverPlacementTarget(
				pt.x,
				pt.y,
				BOARD_HEX_SIZE,
				positions,
				selectableHexes,
				selectableEdges,
				selectableIntersections,
			)
				? "pointer"
				: "grab"
		},
		[
			board,
			boardPointFromClient,
			selectableHexes,
			selectableEdges,
			selectableIntersections,
			viewportRef,
		],
	)

	const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
		handlePointerMove(e)
		updatePlacementCursor(e.clientX, e.clientY)
	}

	const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
		const pending = handlePointerUp(e)
		updatePlacementCursor(e.clientX, e.clientY)
		if (pending) runPickAtClient(pending.clientX, pending.clientY)
	}

	const onPointerLeave = () => {
		const el = viewportRef.current
		if (el && el.style.cursor !== "grabbing") el.style.cursor = "grab"
	}

	return (
		<div
			ref={viewportRef}
			className="relative h-full min-h-0 w-full min-w-0 cursor-grab touch-none"
			onWheel={handleWheel}
			onPointerDown={handlePointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={handlePointerCancel}
			onPointerLeave={onPointerLeave}
			onDoubleClick={resetView}
		>
			{pendingBuildConfirm && onConfirmBuild ? (
				<PlacementConfirmTooltip
					piece={pendingBuildConfirm.piece}
					target={
						pendingBuildConfirm.edgeId !== undefined
							? { kind: "edge", edgeId: pendingBuildConfirm.edgeId }
							: { kind: "intersection", intersectionId: pendingBuildConfirm.intersectionId! }
					}
					view={view}
					viewportWidth={viewportSize.width}
					viewportHeight={viewportSize.height}
					playerColor={playerColor}
					onConfirm={onConfirmBuild}
				/>
			) : null}
			{board && (
				<Suspense fallback={null}>
					<BoardPixiApp
						viewportRef={viewportRef}
						viewportWidth={viewportSize.width}
						viewportHeight={viewportSize.height}
						view={view}
						board={board}
						gameState={gameState}
						selectable={{
							selectableHexes,
							selectableEdges,
							selectableIntersections,
						}}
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
