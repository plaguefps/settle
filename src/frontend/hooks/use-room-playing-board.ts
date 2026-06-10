import type {
	PendingBuildConfirm,
	RoomBoardBindings,
	RoomPlayingBoardState,
} from "@/frontend/hooks/room-game-board-types"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { Piece } from "@/shared/game/types"
import { useCallback, useEffect, useMemo, useState } from "react"
import {
	computeBuildPlacementPolicy,
	isRoadBuildingPlacementFlow,
} from "@/frontend/components/board/build-placement-policy"
import {
	canPlayDevCard,
	isDevCardFlowActive,
	useDevCardActions,
	useDevCardFlow,
} from "@/frontend/hooks/use-dev-card-flow"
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
	board: RoomBoardBindings
	playing: RoomPlayingBoardState
} {
	const [buildMode, setBuildMode] = useState<Piece | null>(null)
	const [pendingBuildConfirm, setPendingBuildConfirm] = useState<PendingBuildConfirm | null>(null)
	const [robberHexPick, setRobberHexPick] = useState<number | null>(null)
	const {
		flow: devCardFlow,
		setFlow: setDevCardFlow,
		resetFlow,
		startConfirm,
		confirmPlay,
	} = useDevCardFlow()

	const isBuildingRoads = publicState?.roadBuildingPending?.userId === userId
	const isRoadBuildingPlacement = isRoadBuildingPlacementFlow(devCardFlow, publicState, userId)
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
		if (!canBuild || devCardFlowActive) {
			setBuildMode(null)
			setPendingBuildConfirm(null)
		}
	}, [canBuild, devCardFlowActive])

	useEffect(() => {
		if (!canMoveRobber) setRobberHexPick(null)
	}, [canMoveRobber])

	useEffect(() => {
		resetFlow()
		setBuildMode(null)
		setPendingBuildConfirm(null)
	}, [publicState?.currentPlayerId, resetFlow])

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === "Escape") setPendingBuildConfirm(null)
		}
		window.addEventListener("keydown", onKeyDown)
		return () => window.removeEventListener("keydown", onKeyDown)
	}, [])

	useEffect(() => {
		setPendingBuildConfirm(null)
	}, [buildMode])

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

	const hasRolled = publicState?.hasRolled ?? false
	const hand = toResourceHand(privateState?.hand)

	const placementPolicy = useMemo(
		() =>
			computeBuildPlacementPolicy({
				publicState,
				hand,
				stock: privateState?.productionStock,
				userId,
				canBuild,
				hasRolled,
				buildMode,
				isRoadBuildingPlacement,
			}),
		[
			publicState,
			hand,
			privateState?.productionStock,
			userId,
			canBuild,
			hasRolled,
			buildMode,
			isRoadBuildingPlacement,
		],
	)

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

	const stealTargets =
		robberHexPick !== null && publicState
			? listStealTargetsOnHex(publicState, robberHexPick, userId)
			: []

	const completeRobberMove = useCallback(
		(hexId: number, stealFrom?: string) => {
			sendAction({ type: "move_robber", hexId, stealFrom })
			setRobberHexPick(null)
		},
		[sendAction],
	)

	const submitBuild = useCallback(
		(piece: Piece, intersectionId?: number, edgeId?: number) => {
			if (piece === "road" && edgeId !== undefined) {
				sendAction({ type: "build_road", edgeId })
			} else if (piece === "settlement" && intersectionId !== undefined) {
				sendAction({ type: "build_settlement", intersectionId })
			} else if (piece === "city" && intersectionId !== undefined) {
				sendAction({ type: "build_city", intersectionId })
			}
			setPendingBuildConfirm(null)
			setBuildMode(null)
		},
		[sendAction],
	)

	const confirmPendingBuild = useCallback(() => {
		if (!pendingBuildConfirm) return
		const { piece, intersectionId, edgeId } = pendingBuildConfirm
		submitBuild(piece, intersectionId, edgeId)
	}, [pendingBuildConfirm, submitBuild])

	const placeBuild = useCallback(
		(piece: Piece, intersectionId?: number, edgeId?: number) => {
			if (buildMode === piece) {
				submitBuild(piece, intersectionId, edgeId)
				return
			}
			setPendingBuildConfirm({ piece, intersectionId, edgeId })
		},
		[buildMode, submitBuild],
	)

	const handleIntersectionClick = useCallback(
		(id: number) => {
			if (!canBuild) return
			const cityAllowed =
				(buildMode === "city" || buildMode === null) &&
				placementPolicy.canBuildCityNow &&
				placementPolicy.upgradeableCityIntersections.includes(id)
			if (cityAllowed) {
				placeBuild("city", id)
				return
			}
			const settlementAllowed =
				(buildMode === "settlement" || buildMode === null) &&
				placementPolicy.canBuildSettlementNow &&
				placementPolicy.buildableSettlementIntersections.includes(id)
			if (settlementAllowed) {
				placeBuild("settlement", id)
			}
		},
		[canBuild, buildMode, placementPolicy, placeBuild],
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
			} else if (
				canBuild &&
				placementPolicy.canBuildRoadNow &&
				placementPolicy.buildableRoadEdges.includes(edgeId) &&
				(buildMode === "road" || buildMode === null)
			) {
				placeBuild("road", undefined, edgeId)
			}
		},
		[
			isBuildingRoads,
			devCardFlow,
			canBuild,
			placementPolicy,
			buildMode,
			sendAction,
			resetFlow,
			placeBuild,
		],
	)

	const playerColor = publicState?.players.find(p => p.userId === userId)?.color ?? "currentColor"

	const board: RoomBoardBindings = {
		onIntersectionClick: handleIntersectionClick,
		onEdgeClick: handleEdgeClick,
		onHexClick: canMoveRobber ? handleHexClick : undefined,
		selectableIntersections:
			placementPolicy.board.selectableIntersections.length > 0
				? placementPolicy.board.selectableIntersections
				: undefined,
		selectableEdges: placementPolicy.board.selectableEdges,
		selectableHexes: canMoveRobber ? selectableRobberHexes : undefined,
		pendingBuildConfirm,
		onConfirmBuild: confirmPendingBuild,
		playerColor,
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
			placementPolicy,
			handleDevCardClick,
			handleDevCardConfirm,
			handleDevCardBankPick,
			handleDevCardRemovePick,
			handleDevCardResourceConfirm,
			resetDevCardFlow: resetFlow,
		},
	}
}
