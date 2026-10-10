import type { BuildPlacementPolicy } from "@/frontend/components/board/build-placement-policy"
import type { DevCardFlow } from "@/frontend/hooks/use-dev-card-flow"
import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { StealTarget } from "@/shared/game/rules/robber"
import type { Piece, Resource, ResourceHand } from "@/shared/game/types"

export type PendingBuildConfirm = {
	piece: Piece
	intersectionId?: number
	edgeId?: number
}

export type RoomBoardBindings = {
	onIntersectionClick: (id: number) => void
	onEdgeClick: (edgeId: number) => void
	onHexClick?: (hexId: number) => void
	selectableIntersections?: number[]
	selectableEdges?: number[]
	selectableHexes?: number[]
	pendingBuildConfirm?: PendingBuildConfirm | null
	onConfirmBuild?: () => void
	playerColor?: string
}

export type RoomSetupBoardState = {
	isMySetupTurn: boolean
	setupPendingIntersection: number | null
	setupCurrentPlayerName: string | undefined
}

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
	placementPolicy: BuildPlacementPolicy
	handleDevCardClick: (card: PlayerPrivateState["devCards"][number]) => void
	handleDevCardConfirm: () => void
	handleDevCardBankPick: (resource: Resource) => void
	handleDevCardRemovePick: (resource: Resource) => void
	handleDevCardResourceConfirm: () => void
	resetDevCardFlow: () => void
	pendingBuildConfirm: PendingBuildConfirm | null
	clearPendingBuildConfirm: () => void
}
