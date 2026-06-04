import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { BOARD_HEX_SIZE } from "@/frontend/components/board/board-layout"
import {
	allIntersectionIds,
	pickEdge,
	pickHex,
	pickIntersection,
} from "@/frontend/components/board/board-pick"
import { useBoardAssets } from "@/frontend/components/board/use-board-assets"
import { useBoardRenderer } from "@/frontend/components/board/use-board-renderer"
import { useBoardViewport } from "@/frontend/components/board/use-board-viewport"
import { usePlacementPopController } from "@/frontend/components/board/use-placement-pop"
import { intersectionPositions } from "@/shared/game/topology/hexes"

type BoardCanvasProps = {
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
}

/** UI for board canvas. */
export function BoardCanvas({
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
}: BoardCanvasProps) {
	const { assetsReady, buildAssets } = useBoardAssets(gameState)
	const placementPop = usePlacementPopController(gameState)
	const {
		viewportRef,
		canvasRef,
		viewportSize,
		view,
		viewRef,
		resetView,
		handleWheel,
		handlePointerDown,
		handlePointerMove,
		handlePointerUp,
		handlePointerCancel,
		boardPointFromClient,
	} = useBoardViewport()

	useBoardRenderer({
		canvasRef,
		viewRef,
		view,
		viewportSize,
		board,
		gameState,
		buildAssets,
		assetsReady,
		placementPop,
		highlightIntersections,
		highlightEdges,
		selectableHexes,
		selectableEdges,
		selectableIntersections,
	})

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

	const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
		const pending = handlePointerUp(e)
		if (pending) runPickAtClient(pending.clientX, pending.clientY)
	}

	return (
		<div ref={viewportRef} className="h-full min-h-0 w-full min-w-0 touch-none">
			<canvas
				ref={canvasRef}
				className="block h-full w-full cursor-grab"
				onWheel={handleWheel}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={onPointerUp}
				onPointerCancel={handlePointerCancel}
				onDoubleClick={resetView}
			/>
		</div>
	)
}
