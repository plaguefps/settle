import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { PlacementBoardTarget } from "@/frontend/components/board/placement-board-point"
import type { Piece } from "@/shared/game/types"
import { boardToViewport } from "@/frontend/components/board/board-view-state"
import { boardPointForPlacement } from "@/frontend/components/board/placement-board-point"
import { CityIcon, RoadIcon, SettlementIcon } from "@/frontend/components/game/icons"
import { Button } from "@/frontend/components/ui/button"

const PIECE_LABEL: Record<Piece, string> = {
	road: "Build road",
	settlement: "Build settlement",
	city: "Upgrade to city",
}

type PlacementConfirmTooltipProps = {
	piece: Piece
	target: PlacementBoardTarget
	view: BoardViewState
	viewportWidth: number
	viewportHeight: number
	playerColor: string
	onConfirm: () => void
}

/** Clickable piece preview shown above a pending build location. */
export function PlacementConfirmTooltip({
	piece,
	target,
	view,
	viewportWidth,
	viewportHeight,
	playerColor,
	onConfirm,
}: PlacementConfirmTooltipProps) {
	const boardPoint = boardPointForPlacement(target)
	if (!boardPoint || viewportWidth <= 0 || viewportHeight <= 0) return null

	const screen = boardToViewport(boardPoint.x, boardPoint.y, viewportWidth, viewportHeight, view)
	const iconSize = Math.max(18, Math.round(24 * view.zoom))
	const buttonSize = iconSize + 10
	const offsetY = Math.max(20, buttonSize + 6)

	return (
		<Button
			type="button"
			variant="outline"
			size="icon"
			className="absolute z-20 -translate-x-1/2 rounded-full border-white/25 bg-card p-1 shadow-md ring-1 ring-primary/50"
			style={{ left: screen.x, top: screen.y - offsetY, width: buttonSize, height: buttonSize }}
			aria-label={PIECE_LABEL[piece]}
			onPointerDown={e => e.stopPropagation()}
			onClick={e => {
				e.stopPropagation()
				onConfirm()
			}}
		>
			{piece === "road" ? (
				<RoadIcon size={iconSize} color={playerColor} />
			) : piece === "settlement" ? (
				<SettlementIcon size={iconSize} color={playerColor} />
			) : (
				<CityIcon size={iconSize} color={playerColor} />
			)}
		</Button>
	)
}
