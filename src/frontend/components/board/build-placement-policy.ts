import type { DevCardFlow } from "@/frontend/hooks/use-dev-card-flow"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { Piece, ResourceHand } from "@/shared/game/types"
import type { UserId } from "@/shared/types/ids"
import {
	listBuildableRoadEdges,
	listBuildableSettlementIntersections,
	listUpgradeableCityIntersections,
} from "@/shared/game/building/validators"
import { BUILD_COSTS, hasResources } from "@/shared/game/types"

type PlacementState = {
	roads: GamePublicState["roads"]
	buildings: GamePublicState["buildings"]
}

export type BuildPlacementBoardPolicy = {
	selectableIntersections: number[]
	selectableEdges: number[] | undefined
}

export type BuildPlacementDockPolicy = {
	showRoad: boolean
	showSettlement: boolean
	showCity: boolean
}

export type BuildPlacementPolicy = {
	buildableRoadEdges: number[]
	buildableSettlementIntersections: number[]
	upgradeableCityIntersections: number[]
	canBuildRoadNow: boolean
	canBuildSettlementNow: boolean
	canBuildCityNow: boolean
	board: BuildPlacementBoardPolicy
	dock: BuildPlacementDockPolicy
}

type ComputeBuildPlacementPolicyParams = {
	publicState: GamePublicState | null
	hand: ResourceHand
	stock: PlayerPrivateState["productionStock"] | undefined
	userId: UserId
	canBuild: boolean
	hasRolled: boolean
	buildMode: Piece | null
	isRoadBuildingPlacement: boolean
}

/** Single source of truth for build eligibility on board highlights and dock buttons. */
export function computeBuildPlacementPolicy({
	publicState,
	hand,
	stock,
	userId,
	canBuild,
	hasRolled,
	buildMode,
	isRoadBuildingPlacement,
}: ComputeBuildPlacementPolicyParams): BuildPlacementPolicy {
	const canAffordRoad = hasResources(hand, BUILD_COSTS.road)
	const canAffordSettlement = hasResources(hand, BUILD_COSTS.settlement)
	const canAffordCity = hasResources(hand, BUILD_COSTS.city)
	const hasRoadPieces = (stock?.roads ?? 0) > 0
	const hasSettlementPieces = (stock?.settlements ?? 0) > 0
	const hasCityPieces = (stock?.cities ?? 0) > 0

	const canBuildRoadNow = canBuild && hasRolled && canAffordRoad && hasRoadPieces
	const canBuildSettlementNow = canBuild && hasRolled && canAffordSettlement && hasSettlementPieces
	const canBuildCityNow = canBuild && hasRolled && canAffordCity && hasCityPieces

	const placementState: PlacementState | null =
		publicState?.roads && publicState.buildings
			? { roads: publicState.roads, buildings: publicState.buildings }
			: null

	const buildableRoadEdges = placementState ? listBuildableRoadEdges(placementState, userId) : []
	const buildableSettlementIntersections = placementState
		? listBuildableSettlementIntersections(placementState, userId, false)
		: []
	const upgradeableCityIntersections = placementState
		? listUpgradeableCityIntersections(placementState, userId)
		: []

	const showRoadPulses =
		isRoadBuildingPlacement ||
		(canBuildRoadNow &&
			buildableRoadEdges.length > 0 &&
			(buildMode === null || buildMode === "road"))
	const showSettlementPulses =
		canBuildSettlementNow &&
		buildableSettlementIntersections.length > 0 &&
		(buildMode === null || buildMode === "settlement")
	const showCityPulses =
		canBuildCityNow &&
		upgradeableCityIntersections.length > 0 &&
		(buildMode === null || buildMode === "city")

	const selectableIntersections: number[] = []
	if (showSettlementPulses) selectableIntersections.push(...buildableSettlementIntersections)
	if (showCityPulses) selectableIntersections.push(...upgradeableCityIntersections)

	return {
		buildableRoadEdges,
		buildableSettlementIntersections,
		upgradeableCityIntersections,
		canBuildRoadNow,
		canBuildSettlementNow,
		canBuildCityNow,
		board: {
			selectableIntersections,
			selectableEdges: showRoadPulses ? buildableRoadEdges : undefined,
		},
		dock: {
			showRoad: canAffordRoad && hasRoadPieces && buildableRoadEdges.length > 0,
			showSettlement:
				canAffordSettlement && hasSettlementPieces && buildableSettlementIntersections.length > 0,
			showCity: canAffordCity && hasCityPieces && upgradeableCityIntersections.length > 0,
		},
	}
}

/** Whether road-building dev card flow is active for placement highlights. */
export function isRoadBuildingPlacementFlow(
	devCardFlow: DevCardFlow,
	publicState: GamePublicState | null,
	userId: UserId,
): boolean {
	return publicState?.roadBuildingPending?.userId === userId || devCardFlow.step === "road_building"
}
