import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import {
	BOARD_CANVAS_HEIGHT,
	BOARD_CANVAS_WIDTH,
	BOARD_CONTENT_BOUNDS,
} from "@/frontend/components/board/board-bounds"

/** Apply pan/zoom to a Pixi board stage container (matches canvas transform). */
export function applyBoardStageTransform(
	container: {
		position: { set: (x: number, y: number) => void }
		scale: { set: (x: number, y: number) => void }
	},
	viewportWidth: number,
	viewportHeight: number,
	view: BoardViewState,
): void {
	const cx = viewportWidth / 2
	const cy = viewportHeight / 2
	const boardCx = BOARD_CONTENT_BOUNDS.centerX
	const boardCy = BOARD_CONTENT_BOUNDS.centerY

	container.position.set(cx + view.panX - boardCx * view.zoom, cy + view.panY - boardCy * view.zoom)
	container.scale.set(view.zoom, view.zoom)
}

export { BOARD_CANVAS_WIDTH, BOARD_CANVAS_HEIGHT }
