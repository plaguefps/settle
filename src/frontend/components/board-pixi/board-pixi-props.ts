import type { BoardViewState } from "@/frontend/components/board/board-view-state"
import type { FlyingResource, HexHighlight } from "@/frontend/game-animation/animation-state"
import type { PendingBuildConfirm } from "@/frontend/hooks/room-game-board-types"
import type { RoomBoardBindings } from "@/frontend/hooks/room-game-board-types"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { Container } from "pixi.js"
import type { RefObject } from "react"

export type BoardPixiSelectableProps = {
	selectableIntersections?: number[]
	selectableEdges?: number[]
	selectableHexes?: number[]
}

export type BoardPixiInteractionProps = BoardPixiSelectableProps & {
	onIntersectionClick?: (id: number) => void
	onEdgeClick?: (id: number) => void
	onHexClick?: (hexId: number) => void
	pendingBuildConfirm?: PendingBuildConfirm | null
	onConfirmBuild?: () => void
	playerColor?: string
}

export type BoardPixiOverlayProps = {
	overlayContainerRef?: RefObject<Container | null>
	hexHighlights?: HexHighlight[]
	flyingResources?: FlyingResource[]
}

export type BoardPixiViewportCallbacks = {
	onViewportReady?: (el: HTMLElement | null) => void
	onViewChange?: (view: BoardViewState) => void
	onViewportSizeChange?: (size: { width: number; height: number }) => void
	onStageRef?: (stage: Container | null) => void
}

export type BoardPixiCoreProps = {
	board: ReadonlyBoardSnapshot | null
	gameState: GamePublicState | null
}

export type BoardPixiProps = BoardPixiCoreProps &
	BoardPixiInteractionProps &
	BoardPixiOverlayProps &
	BoardPixiViewportCallbacks

export type BoardPixiAppProps = {
	viewportRef: RefObject<HTMLDivElement | null>
	viewportWidth: number
	viewportHeight: number
	view: BoardViewState
	board: ReadonlyBoardSnapshot
	gameState: GamePublicState | null
	selectable: BoardPixiSelectableProps
} & Pick<BoardPixiViewportCallbacks, "onStageRef"> &
	BoardPixiOverlayProps

export function roomBoardBindingsToPixiProps(
	bindings: RoomBoardBindings,
): BoardPixiInteractionProps {
	return {
		onIntersectionClick: bindings.onIntersectionClick,
		onEdgeClick: bindings.onEdgeClick,
		onHexClick: bindings.onHexClick,
		selectableIntersections: bindings.selectableIntersections,
		selectableEdges: bindings.selectableEdges,
		selectableHexes: bindings.selectableHexes,
		pendingBuildConfirm: bindings.pendingBuildConfirm,
		onConfirmBuild: bindings.onConfirmBuild,
		playerColor: bindings.playerColor,
	}
}
