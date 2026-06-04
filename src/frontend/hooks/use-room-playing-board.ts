import type {
	RoomBoardCanvasBindings,
	RoomPlayingBoardState,
} from "@/frontend/hooks/room-game-board-types"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { Piece } from "@/shared/game/types"
import { useCallback, useEffect, useMemo, useState } from "react"
import {
	canPlayDevCard,
	isDevCardFlowActive,
	useDevCardActions,
	useDevCardFlow,
} from "@/frontend/hooks/use-dev-card-flow"
import {
	listBuildableRoadEdges,
	listBuildableSettlementIntersections,
} from "@/shared/game/building/validators"
import { hasTurnBlockingPendingFromPublic } from "@/shared/game/playing-turn-blockers"
import { listStealTargetsOnHex } from "@/shared/game/rules/robber"
import { HEX_COUNT } from "@/shared/game/topology/hexes"
import { toResourceHand } from "@/shared/game/types"

type UseRoomPlayingBoardParams = {
	publicState: GamePublicState | null
	privateState: PlayerPrivateState | null
	userId: string
	sendAction: (action: GameAction) => void
}

/** Playing-phase board modes, robber/dev-card flows, and click handlers. */
export function useRoomPlayingBoard({
	publicState,
	privateState,
	userId,
	sendAction,
}: UseRoomPlayingBoardParams): {
	board: RoomBoardCanvasBindings
	playing: RoomPlayingBoardState
} {
	const [buildMode, setBuildMode] = useState<Piece | null>(null)
	const [robberHexPick, setRobberHexPick] = useState<number | null>(null)
	const {
		flow: devCardFlow,
		setFlow: setDevCardFlow,
		resetFlow,
		startConfirm,
		confirmPlay,
	} = useDevCardFlow()

	const isBuildingRoads = publicState?.roadBuildingPending?.userId === userId
	const isRoadBuildingPlacement = isBuildingRoads || devCardFlow.step === "road_building"
	const devCardFlowActive =
		isDevCardFlowActive(devCardFlow) || publicState?.roadBuildingPending?.userId === userId

	const isMyTurn = publicState?.phase === "playing" && publicState.currentPlayerId === userId
	const pendingDiscard = publicState?.pendingDiscard.includes(userId) ?? false
	const mustResolveRobber = publicState ? hasTurnBlockingPendingFromPublic(publicState) : false
	const canBuild = isMyTurn && !pendingDiscard && !mustResolveRobber && !devCardFlowActive
	const canMoveRobber =
		isMyTurn &&
		(publicState?.pendingRobberMove ?? false) &&
		(publicState?.pendingDiscard.length ?? 0) === 0 &&
		devCardFlow.step === "idle" &&
		!pendingDiscard

	const selectableRobberHexes = useMemo(() => {
		const board = publicState?.board
		if (!canMoveRobber || !board) return []
		return Array.from({ length: HEX_COUNT }, (_, hexId) => hexId).filter(
			hexId => hexId !== board.robberHexId,
		)
	}, [canMoveRobber, publicState?.board])

	useEffect(() => {
		if (!canBuild || devCardFlowActive) setBuildMode(null)
	}, [canBuild, devCardFlowActive])

	useEffect(() => {
		if (!canMoveRobber) setRobberHexPick(null)
	}, [canMoveRobber])

	useEffect(() => {
		resetFlow()
		setBuildMode(null)
	}, [publicState?.currentPlayerId, resetFlow])

	useEffect(() => {
		if (devCardFlow.step !== "road_building") return
		if (publicState?.roadBuildingPending?.userId === userId) return
		if (publicState?.devCardPlayedThisTurn) resetFlow()
	}, [
		devCardFlow.step,
		publicState?.roadBuildingPending?.userId,
		publicState?.devCardPlayedThisTurn,
		userId,
		resetFlow,
	])

	const roads = publicState?.roads
	const buildings = publicState?.buildings
	const buildableRoadEdges = useMemo(() => {
		if (!roads || !buildings) return []
		if (!isRoadBuildingPlacement && buildMode !== "road") return []
		return listBuildableRoadEdges({ roads: [...roads], buildings: [...buildings] }, userId)
	}, [roads, buildings, userId, isRoadBuildingPlacement, buildMode])

	const buildableSettlementIntersections = useMemo(() => {
		if (!publicState || !canBuild || buildMode !== "settlement") return []
		return listBuildableSettlementIntersections(
			{ roads: [...publicState.roads], buildings: [...publicState.buildings] },
			userId,
			false,
		)
	}, [publicState, canBuild, buildMode, userId])

	const confirmDevCardId = devCardFlow.step === "confirm" ? devCardFlow.cardId : null

	const {
		handleDevCardBankPick,
		handleDevCardRemovePick,
		handleDevCardResourceConfirm,
		handleDevCardConfirm,
	} = useDevCardActions({
		flow: devCardFlow,
		setFlow: setDevCardFlow,
		resetFlow,
		confirmPlay,
		sendAction,
		publicState,
	})

	const handleDevCardClick = useCallback(
		(card: PlayerPrivateState["devCards"][number]) => {
			if (!publicState || !canPlayDevCard(publicState, userId, card, devCardFlowActive)) return
			startConfirm(card.id, card.type)
		},
		[publicState, userId, devCardFlowActive, startConfirm],
	)

	const hand = toResourceHand(privateState?.hand)

	const stealTargets =
		robberHexPick !== null && publicState
			? listStealTargetsOnHex(publicState, robberHexPick, userId)
			: []

	const selectableEdges =
		isRoadBuildingPlacement || buildMode === "road" ? buildableRoadEdges : undefined

	const completeRobberMove = useCallback(
		(hexId: number, stealFrom?: string) => {
			sendAction({ type: "move_robber", hexId, stealFrom })
			setRobberHexPick(null)
		},
		[sendAction],
	)

	const handleIntersectionClick = useCallback(
		(id: number) => {
			if (!canBuild) return
			if (buildMode === "settlement") {
				sendAction({ type: "build_settlement", intersectionId: id })
			} else if (buildMode === "city") {
				sendAction({ type: "build_city", intersectionId: id })
			}
		},
		[canBuild, buildMode, sendAction],
	)

	const handleHexClick = useCallback(
		(hexId: number) => {
			if (!canMoveRobber || !publicState) return
			const targets = listStealTargetsOnHex(publicState, hexId, userId)
			if (targets.length <= 1) {
				completeRobberMove(hexId, targets[0]?.userId)
				return
			}
			setRobberHexPick(hexId)
		},
		[canMoveRobber, publicState, userId, completeRobberMove],
	)

	const handleEdgeClick = useCallback(
		(edgeId: number) => {
			if (isBuildingRoads) {
				sendAction({ type: "place_road_building", edgeId })
			} else if (devCardFlow.step === "road_building") {
				sendAction({
					type: "play_road_building",
					cardId: devCardFlow.cardId,
					edgeId,
				})
				resetFlow()
			} else if (canBuild && buildMode === "road") {
				sendAction({ type: "build_road", edgeId })
				setBuildMode(null)
			}
		},
		[isBuildingRoads, devCardFlow, canBuild, buildMode, sendAction, resetFlow],
	)

	const board: RoomBoardCanvasBindings = {
		onIntersectionClick: handleIntersectionClick,
		onEdgeClick: handleEdgeClick,
		onHexClick: canMoveRobber ? handleHexClick : undefined,
		selectableIntersections:
			buildableSettlementIntersections.length > 0 ? buildableSettlementIntersections : undefined,
		selectableEdges,
		selectableHexes: canMoveRobber ? selectableRobberHexes : undefined,
	}

	return {
		board,
		playing: {
			canBuild,
			canMoveRobber,
			buildMode,
			setBuildMode,
			robberHexPick,
			setRobberHexPick,
			stealTargets,
			devCardFlow,
			devCardFlowActive,
			confirmDevCardId,
			hand,
			handleDevCardClick,
			handleDevCardConfirm,
			handleDevCardBankPick,
			handleDevCardRemovePick,
			handleDevCardResourceConfirm,
			resetDevCardFlow: resetFlow,
		},
	}
}
