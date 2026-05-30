import type { GameAction, GamePublicState, PlayerPrivateState } from "@/game/protocol/messages"
import type { Piece, Resource, ResourceHand } from "@/game/types"
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"
import { BoardCanvas } from "@/components/board/board-canvas"
import { BoardArea } from "@/components/game-room/board-area"
import { GameRoomLayout } from "@/components/game-room/game-room-layout"
import { PlayingActionBar } from "@/components/game-room/playing/playing-controls"
import { PlayingSidePanel } from "@/components/game-room/playing/playing-side-panel"
import { RightRail } from "@/components/game-room/right-rail"
import { SetupPanel } from "@/components/game-room/setup-panel"
import { TurnPrompt } from "@/components/game-room/turn-prompt"
import {
	getPlayersOnHex,
	listBuildableRoadEdges,
	listBuildableSettlementIntersections,
} from "@/game/rules/validators"
import { HEX_COUNT, INTERSECTION_EDGES } from "@/game/topology/hexes"
import { canPlayDevCard, isDevCardFlowActive, useDevCardFlow } from "@/hooks/use-dev-card-flow"

type RoomGameViewProps = {
	roomName: string
	connected: boolean
	userId: string
	publicState: GamePublicState | null
	privateState: PlayerPrivateState | null
	sendAction: (action: GameAction) => void
	errors?: ReactNode
}

/** In-game room UI: board, rails, log, and turn controls (setup + playing). */
export function RoomGameView({
	roomName,
	connected,
	userId,
	publicState,
	privateState,
	sendAction,
	errors,
}: RoomGameViewProps) {
	const [buildMode, setBuildMode] = useState<Piece | null>(null)
	const [robberHexPick, setRobberHexPick] = useState<number | null>(null)
	const {
		flow: devCardFlow,
		setFlow: setDevCardFlow,
		resetFlow,
		startConfirm,
		confirmPlay,
	} = useDevCardFlow()

	const phase = publicState?.phase ?? "setup"
	const isBuildingRoads = publicState?.roadBuildingPending?.userId === userId
	const isRoadBuildingPlacement = isBuildingRoads || devCardFlow.step === "road_building"
	const devCardFlowActive =
		isDevCardFlowActive(devCardFlow) || publicState?.roadBuildingPending?.userId === userId

	const isMyTurn = phase === "playing" && publicState?.currentPlayerId === userId
	const pendingDiscard = publicState?.pendingDiscard.includes(userId) ?? false
	const mustResolveRobber =
		(publicState?.pendingDiscard.length ?? 0) > 0 || (publicState?.pendingRobberMove ?? false)
	const canBuild = isMyTurn && !pendingDiscard && !mustResolveRobber && !devCardFlowActive
	const canMoveRobber =
		isMyTurn &&
		(publicState?.pendingRobberMove ?? false) &&
		(publicState?.pendingDiscard.length ?? 0) === 0 &&
		devCardFlow.step === "idle" &&
		!pendingDiscard

	const selectableRobberHexes = useMemo(() => {
		if (!canMoveRobber || !publicState?.board) return []
		return Array.from({ length: HEX_COUNT }, (_, hexId) => hexId).filter(
			hexId => hexId !== publicState.board!.robberHexId,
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
		return listBuildableRoadEdges({ roads, buildings }, userId)
	}, [roads, buildings, userId, isRoadBuildingPlacement, buildMode])

	const isMySetupTurn = phase === "setup" && publicState?.currentPlayerId === userId
	const setupPendingIntersection = publicState?.setupPendingIntersection ?? null

	const buildableSettlementIntersections = useMemo(() => {
		if (!publicState) return []
		const setupBuilding = phase === "setup" && isMySetupTurn && setupPendingIntersection === null
		const buildModeSettlement = phase === "playing" && canBuild && buildMode === "settlement"
		if (!setupBuilding && !buildModeSettlement) return []
		return listBuildableSettlementIntersections(
			{ roads: publicState.roads, buildings: publicState.buildings },
			userId,
			setupBuilding,
		)
	}, [publicState, phase, isMySetupTurn, setupPendingIntersection, canBuild, buildMode, userId])

	const confirmDevCardId = devCardFlow.step === "confirm" ? devCardFlow.cardId : null

	const handleDevCardClick = useCallback(
		(card: PlayerPrivateState["devCards"][number]) => {
			if (!publicState || !canPlayDevCard(publicState, userId, card, devCardFlowActive)) return
			startConfirm(card.id, card.type)
		},
		[publicState, userId, devCardFlowActive, startConfirm],
	)

	const handleDevCardBankPick = useCallback(
		(resource: Resource) => {
			setDevCardFlow(current => {
				if (current.step === "monopoly") {
					const next = current.resources[0] === resource ? [] : ([resource] as Resource[])
					return { ...current, resources: next }
				}
				if (current.step === "year_of_plenty") {
					if (!publicState) return current
					const picked = current.resources.filter(r => r === resource).length
					if ((publicState.bankStock[resource] ?? 0) <= picked) return current
					if (current.resources.length >= 2) return current
					return { ...current, resources: [...current.resources, resource] }
				}
				return current
			})
		},
		[publicState, setDevCardFlow],
	)

	const handleDevCardRemovePick = useCallback(
		(resource: Resource) => {
			setDevCardFlow(current => {
				if (current.step !== "monopoly" && current.step !== "year_of_plenty") return current
				const removeIdx = current.resources.lastIndexOf(resource)
				if (removeIdx < 0) return current
				const resources = [...current.resources]
				resources.splice(removeIdx, 1)
				return { ...current, resources }
			})
		},
		[setDevCardFlow],
	)

	const handleDevCardResourceConfirm = useCallback(() => {
		if (devCardFlow.step === "monopoly" && devCardFlow.resources[0]) {
			sendAction({
				type: "play_monopoly",
				cardId: devCardFlow.cardId,
				resource: devCardFlow.resources[0],
			})
			resetFlow()
		} else if (devCardFlow.step === "year_of_plenty" && devCardFlow.resources.length === 2) {
			sendAction({
				type: "play_year_of_plenty",
				cardId: devCardFlow.cardId,
				resources: [devCardFlow.resources[0]!, devCardFlow.resources[1]!],
			})
			resetFlow()
		}
	}, [devCardFlow, sendAction, resetFlow])

	const handleDevCardConfirm = useCallback(() => {
		if (devCardFlow.step === "confirm" && devCardFlow.cardType === "knight") {
			sendAction({ type: "activate_knight", cardId: devCardFlow.cardId })
			resetFlow()
			return
		}
		confirmPlay()
	}, [devCardFlow, sendAction, resetFlow, confirmPlay])

	const hand = (privateState?.hand ?? {}) as ResourceHand

	const setupRoadEdges =
		setupPendingIntersection !== null
			? getAdjacentEdges(setupPendingIntersection).filter(
					edgeId => !publicState?.roads.some(r => r.edgeId === edgeId),
				)
			: []

	const stealTargets =
		robberHexPick !== null && publicState
			? stealTargetsOnHex(publicState, robberHexPick, userId)
			: []

	const robberPrompt = "Move the robber — click a hex on the board"

	const selectableEdges =
		isRoadBuildingPlacement || buildMode === "road" ? buildableRoadEdges : undefined

	const completeRobberMove = (hexId: number, stealFrom?: string) => {
		sendAction({ type: "move_robber", hexId, stealFrom })
		setRobberHexPick(null)
	}

	const handleIntersectionClick = (id: number) => {
		if (phase === "setup" && isMySetupTurn && setupPendingIntersection === null) {
			sendAction({ type: "setup_build_settlement", intersectionId: id })
		} else if (phase === "playing" && canBuild && buildMode === "settlement") {
			sendAction({ type: "build_settlement", intersectionId: id })
		} else if (phase === "playing" && canBuild && buildMode === "city") {
			sendAction({ type: "build_city", intersectionId: id })
		}
	}

	const handleHexClick = (hexId: number) => {
		if (!canMoveRobber || !publicState) return
		const targets = stealTargetsOnHex(publicState, hexId, userId)
		if (targets.length <= 1) {
			completeRobberMove(hexId, targets[0]?.userId)
			return
		}
		setRobberHexPick(hexId)
	}

	const handleEdgeClick = (edgeId: number) => {
		if (phase === "setup" && isMySetupTurn && setupPendingIntersection !== null) {
			sendAction({ type: "setup_build_road", edgeId })
		} else if (phase === "playing" && isBuildingRoads) {
			sendAction({ type: "place_road_building", edgeId })
		} else if (phase === "playing" && devCardFlow.step === "road_building") {
			sendAction({
				type: "play_road_building",
				cardId: devCardFlow.cardId,
				edgeId,
			})
			resetFlow()
		} else if (phase === "playing" && canBuild && buildMode === "road") {
			sendAction({ type: "build_road", edgeId })
			setBuildMode(null)
		}
	}

	const setupCurrentPlayerName = publicState?.players.find(
		p => p.userId === publicState.currentPlayerId,
	)?.displayName

	const rightRailChildren = (
		<>
			{phase === "setup" && (
				<SetupPanel
					isMyTurn={isMySetupTurn}
					setupRound={publicState?.setupRound ?? null}
					pendingRoad={setupPendingIntersection !== null}
					currentPlayerName={setupCurrentPlayerName}
					userId={userId}
				/>
			)}
			{phase === "playing" && publicState && (
				<PlayingSidePanel
					publicState={publicState}
					userId={userId}
					canMoveRobber={canMoveRobber}
					robberHexPick={robberHexPick}
					stealTargets={stealTargets}
					onRobberHexPickChange={setRobberHexPick}
					sendAction={sendAction}
					robberPrompt={robberPrompt}
				/>
			)}
		</>
	)

	const actionBar =
		phase === "playing" && privateState && publicState ? (
			<PlayingActionBar
				publicState={publicState}
				privateState={privateState}
				userId={userId}
				canBuild={canBuild}
				buildMode={buildMode}
				onBuildModeChange={setBuildMode}
				hand={hand}
				sendAction={sendAction}
				devCardFlow={devCardFlow}
				devCardFlowActive={devCardFlowActive}
				canPlayDevCard={card =>
					publicState ? canPlayDevCard(publicState, userId, card, devCardFlowActive) : false
				}
				confirmDevCardId={confirmDevCardId}
				onDevCardClick={handleDevCardClick}
				onDevCardConfirm={handleDevCardConfirm}
				onDevCardCancel={resetFlow}
				onDevCardBankPick={handleDevCardBankPick}
				onDevCardRemovePick={handleDevCardRemovePick}
				onDevCardResourceConfirm={handleDevCardResourceConfirm}
			/>
		) : phase === "setup" ? (
			<div className="flex shrink-0 items-stretch gap-3 border-t border-white/10 px-4 py-3">
				<div className="flex flex-1 items-center justify-center rounded-lg border border-white/20 bg-card shadow-sm">
					<TurnPrompt
						phase="setup"
						isMyTurn={isMySetupTurn}
						buildMode={null}
						pendingDiscard={false}
						canMoveRobber={false}
						hasRolled={false}
						setupPendingRoad={setupPendingIntersection !== null}
						setupIsMyTurn={isMySetupTurn}
						userId={userId}
						currentPlayerName={setupCurrentPlayerName}
					/>
				</div>
			</div>
		) : undefined

	return (
		<GameRoomLayout
			roomName={roomName}
			connected={connected}
			phase={phase}
			errors={errors}
			board={
				<BoardArea footer={actionBar}>
					{publicState?.board ? (
						<BoardCanvas
							board={publicState.board}
							gameState={publicState}
							onIntersectionClick={handleIntersectionClick}
							onEdgeClick={handleEdgeClick}
							onHexClick={canMoveRobber ? handleHexClick : undefined}
							highlightEdges={setupRoadEdges}
							highlightIntersections={buildableSettlementIntersections}
							selectableIntersections={
								buildableSettlementIntersections.length > 0
									? buildableSettlementIntersections
									: undefined
							}
							selectableEdges={selectableEdges}
							selectableHexes={canMoveRobber ? selectableRobberHexes : undefined}
						/>
					) : (
						<div className="flex flex-1 items-center justify-center text-sm text-primary-foreground/60">
							Loading board…
						</div>
					)}
				</BoardArea>
			}
			rightRail={
				publicState ? (
					<RightRail
						publicState={publicState}
						currentPlayerId={publicState.currentPlayerId}
						viewerUserId={userId}
					>
						{rightRailChildren}
					</RightRail>
				) : (
					<aside className="w-72 shrink-0 self-stretch bg-game-rail p-3" />
				)
			}
		/>
	)
}

function stealTargetsOnHex(
	publicState: GamePublicState,
	hexId: number,
	thiefId: string,
): { userId: string; displayName: string }[] {
	const onHex = getPlayersOnHex({ buildings: publicState.buildings }, hexId)
	return onHex
		.filter(g => g.playerId !== thiefId)
		.filter(g => {
			const count = publicState.playerStates.find(p => p.userId === g.playerId)?.resourceCount ?? 0
			return count > 0
		})
		.map(g => ({
			userId: g.playerId,
			displayName:
				publicState.players.find(p => p.userId === g.playerId)?.displayName ?? g.playerId,
		}))
}

function getAdjacentEdges(intersectionId: number): number[] {
	return INTERSECTION_EDGES[intersectionId] ?? []
}
