import type {
	RoomBoardCanvasBindings,
	RoomSetupBoardState,
} from "@/frontend/hooks/room-game-board-types"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { useCallback, useMemo } from "react"
import { listBuildableSettlementIntersections } from "@/shared/game/building/validators"
import { INTERSECTION_EDGES } from "@/shared/game/topology/hexes"

type UseRoomSetupBoardParams = {
	publicState: GamePublicState | null
	userId: string
	sendAction: (action: GameAction) => void
}

/** Setup-phase board highlights and placement click handlers. */
export function useRoomSetupBoard({ publicState, userId, sendAction }: UseRoomSetupBoardParams): {
	board: RoomBoardCanvasBindings
	setup: RoomSetupBoardState
} {
	const isMySetupTurn = publicState?.phase === "setup" && publicState.currentPlayerId === userId
	const setupPendingIntersection = publicState?.setupPendingIntersection ?? null

	const buildableSettlementIntersections = useMemo(() => {
		if (!publicState || !isMySetupTurn || setupPendingIntersection !== null) return []
		return listBuildableSettlementIntersections(
			{ roads: [...publicState.roads], buildings: [...publicState.buildings] },
			userId,
			true,
		)
	}, [publicState, isMySetupTurn, setupPendingIntersection, userId])

	const setupRoadEdges =
		setupPendingIntersection !== null
			? (INTERSECTION_EDGES[setupPendingIntersection] ?? []).filter(
					edgeId => !publicState?.roads.some(r => r.edgeId === edgeId),
				)
			: []

	const handleIntersectionClick = useCallback(
		(id: number) => {
			if (isMySetupTurn && setupPendingIntersection === null) {
				sendAction({ type: "setup_build_settlement", intersectionId: id })
			}
		},
		[isMySetupTurn, setupPendingIntersection, sendAction],
	)

	const handleEdgeClick = useCallback(
		(edgeId: number) => {
			if (isMySetupTurn && setupPendingIntersection !== null) {
				sendAction({ type: "setup_build_road", edgeId })
			}
		},
		[isMySetupTurn, setupPendingIntersection, sendAction],
	)

	const setupCurrentPlayerName = publicState?.players.find(
		p => p.userId === publicState.currentPlayerId,
	)?.displayName

	const board: RoomBoardCanvasBindings = {
		onIntersectionClick: handleIntersectionClick,
		onEdgeClick: handleEdgeClick,
		highlightEdges: setupRoadEdges,
		highlightIntersections:
			buildableSettlementIntersections.length > 0 ? buildableSettlementIntersections : undefined,
		selectableIntersections:
			buildableSettlementIntersections.length > 0 ? buildableSettlementIntersections : undefined,
	}

	return {
		board,
		setup: {
			isMySetupTurn,
			setupPendingIntersection,
			setupCurrentPlayerName,
		},
	}
}
