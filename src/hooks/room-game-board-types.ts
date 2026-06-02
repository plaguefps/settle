import type { StealTarget } from "@/game/rules/robber"
import type { PlayerPrivateState } from "@/game/state/game-schemas"
import type { Piece, Resource, ResourceHand } from "@/game/types"
import type { DevCardFlow } from "@/hooks/use-dev-card-flow"

/** Props wired from room hooks into {@link BoardCanvas}. */
export type RoomBoardCanvasBindings = {
	onIntersectionClick: (id: number) => void
	onEdgeClick: (edgeId: number) => void
	onHexClick?: (hexId: number) => void
	highlightEdges?: number[]
	highlightIntersections?: number[]
	selectableIntersections?: number[]
	selectableEdges?: number[]
	selectableHexes?: number[]
}

/** Setup-phase board hook return (rail + turn prompt). */
export type RoomSetupBoardState = {
	isMySetupTurn: boolean
	setupPendingIntersection: number | null
	setupCurrentPlayerName: string | undefined
}

/** Playing-phase board hook return (controls + robber + dev cards). */
export type RoomPlayingBoardState = {
	canBuild: boolean
	canMoveRobber: boolean
	buildMode: Piece | null
	setBuildMode: (mode: Piece | null) => void
	robberHexPick: number | null
	setRobberHexPick: (hexId: number | null) => void
	stealTargets: StealTarget[]
	devCardFlow: DevCardFlow
	devCardFlowActive: boolean
	confirmDevCardId: string | null
	hand: ResourceHand
	handleDevCardClick: (card: PlayerPrivateState["devCards"][number]) => void
	handleDevCardConfirm: () => void
	handleDevCardBankPick: (resource: Resource) => void
	handleDevCardRemovePick: (resource: Resource) => void
	handleDevCardResourceConfirm: () => void
	resetDevCardFlow: () => void
}
