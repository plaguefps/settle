import type { GamePublicState, PlayerPrivateState } from "@/game/protocol/messages"
import type { Piece, Resource, ResourceHand } from "@/game/types"
import { createFileRoute, Link } from "@tanstack/react-router"
import { Result } from "better-result"
import { useCallback, useEffect, useMemo, useState } from "react"
import { BoardCanvas } from "@/components/board/board-canvas"
import { BoardArea } from "@/components/game-room/board-area"
import { GameRoomLayout } from "@/components/game-room/game-room-layout"
import { LobbyPanel } from "@/components/game-room/lobby-panel"
import { PlayerList } from "@/components/game-room/player-list"
import { PlayingActionBar } from "@/components/game-room/playing/playing-controls"
import { PlayingSidePanel } from "@/components/game-room/playing/playing-side-panel"
import { RightRail } from "@/components/game-room/right-rail"
import { SetupPanel } from "@/components/game-room/setup-panel"
import { TurnPrompt } from "@/components/game-room/turn-prompt"
import { formatGameWireError } from "@/errors/game"
import {
	getPlayersOnHex,
	listPlaceableRoadEdges,
	listPlaceableSettlementIntersections,
} from "@/game/rules/validators"
import { HEX_COUNT, INTERSECTION_EDGES } from "@/game/topology/hexes"
import { canPlayDevCard, isDevCardFlowActive, useDevCardFlow } from "@/hooks/use-dev-card-flow"
import { useRoomSocket } from "@/hooks/use-room-socket"
import { authClient } from "@/lib/auth-client"
import { getRoomSnapshot, joinRoom } from "@/lib/room-api"

export const Route = createFileRoute("/room/$roomId")({
	component: RoomPage,
})

function RoomPage() {
	const { roomId } = Route.useParams()
	const { data: session } = authClient.useSession()
	const userId = session?.user.id ?? ""
	const displayName = session?.user.name ?? "Player"
	const { publicState, privateState, connected, lastError, sendAction, setPublicState } =
		useRoomSocket(roomId, userId, displayName)

	const [joinError, setJoinError] = useState<string | null>(null)
	const [buildMode, setBuildMode] = useState<Piece | null>(null)
	const [robberHexPick, setRobberHexPick] = useState<number | null>(null)
	const {
		flow: devCardFlow,
		setFlow: setDevCardFlow,
		resetFlow,
		startConfirm,
		confirmPlay,
	} = useDevCardFlow()
	const isPlacingRoadBuilding =
		devCardFlow.step === "road_building" || publicState?.roadBuildingPending?.userId === userId
	const devCardFlowActive =
		isDevCardFlowActive(devCardFlow) || publicState?.roadBuildingPending?.userId === userId

	useEffect(() => {
		if (!userId || !roomId) return

		let cancelled = false

		async function ensureJoined() {
			const joinResult = await joinRoom(roomId)
			const joinDeserialized = Result.deserialize<{ roomId: string }, { tag: string }>(joinResult)
			if (cancelled) return
			if (Result.isError(joinDeserialized)) {
				const err = joinDeserialized.error as {
					_tag?: string
					tag?: string
					message?: string
				}
				setJoinError(err.message ?? err._tag ?? err.tag ?? "Failed to join room")
				return
			}

			setJoinError(null)

			const snapshotResult = await getRoomSnapshot(roomId)
			const snapshotDeserialized = Result.deserialize<GamePublicState, { tag: string }>(
				snapshotResult,
			)
			if (cancelled) return
			if (Result.isOk(snapshotDeserialized)) {
				setPublicState(snapshotDeserialized.value)
			}
		}

		void ensureJoined()

		return () => {
			cancelled = true
		}
	}, [roomId, userId, setPublicState])

	const phase = publicState?.phase ?? "lobby"
	const isMyTurn = phase === "playing" && publicState?.currentPlayerId === userId
	const pendingDiscard = publicState?.pendingDiscard.includes(userId) ?? false
	const mustResolveRobber =
		(publicState?.pendingDiscard.length ?? 0) > 0 || (publicState?.pendingRobberMove ?? false)
	const canBuild =
		Boolean(session) && isMyTurn && !pendingDiscard && !mustResolveRobber && !devCardFlowActive
	const canMoveRobberFromSeven =
		isMyTurn &&
		(publicState?.pendingRobberMove ?? false) &&
		(publicState?.pendingDiscard.length ?? 0) === 0 &&
		devCardFlow.step === "idle"
	const canMoveRobberKnight = isMyTurn && devCardFlow.step === "knight" && !pendingDiscard
	const canMoveRobber = canMoveRobberFromSeven || canMoveRobberKnight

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
	const placeableRoadEdges = useMemo(() => {
		if (!roads || !buildings) return []
		if (!isPlacingRoadBuilding && buildMode !== "road") return []
		return listPlaceableRoadEdges({ roads, buildings }, userId)
	}, [roads, buildings, userId, isPlacingRoadBuilding, buildMode])

	const isMySetupTurn = phase === "setup" && publicState?.currentPlayerId === userId
	const setupPendingIntersection = publicState?.setupPendingIntersection ?? null

	const placeableSettlementIntersections = useMemo(() => {
		if (!publicState) return []
		const setupPlacing = phase === "setup" && isMySetupTurn && setupPendingIntersection === null
		const buildPlacing = phase === "playing" && canBuild && buildMode === "settlement"
		if (!setupPlacing && !buildPlacing) return []
		return listPlaceableSettlementIntersections(
			{ roads: publicState.roads, buildings: publicState.buildings },
			userId,
			setupPlacing,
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

	if (!session) {
		return (
			<div className="flex min-h-screen items-center justify-center bg-game-ocean text-primary-foreground">
				<Link to="/" className="text-primary hover:underline">
					Sign in to join
				</Link>
			</div>
		)
	}

	const isHost = publicState?.hostId === userId
	const me = publicState?.players.find(p => p.userId === userId)
	const allReady = publicState?.players.every(p => p.ready) ?? false
	const canStart = isHost && allReady && (publicState?.players.length ?? 0) >= 2

	const errorMessage = formatGameWireError(lastError)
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

	const robberMoveAction =
		devCardFlow.step === "knight"
			? { type: "play_knight" as const, cardId: devCardFlow.cardId }
			: { type: "move_robber" as const }

	const robberPrompt =
		devCardFlow.step === "knight"
			? "Knight — move the robber (click a hex)"
			: "Move the robber — click a hex on the board"

	const selectableEdges =
		isPlacingRoadBuilding || buildMode === "road" ? placeableRoadEdges : undefined

	const completeRobberMove = (hexId: number, stealFrom?: string) => {
		if (robberMoveAction.type === "play_knight") {
			sendAction({
				type: "play_knight",
				cardId: robberMoveAction.cardId,
				hexId,
				stealFrom,
			})
			resetFlow()
		} else {
			sendAction({ type: "move_robber", hexId, stealFrom })
		}
		setRobberHexPick(null)
	}

	const handleIntersectionClick = (id: number) => {
		if (phase === "setup" && isMySetupTurn && setupPendingIntersection === null) {
			sendAction({ type: "setup_place_settlement", intersectionId: id })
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
			sendAction({ type: "setup_place_road", edgeId })
		} else if (
			phase === "playing" &&
			isPlacingRoadBuilding &&
			devCardFlow.step === "road_building"
		) {
			sendAction({
				type: "play_road_building",
				cardId: devCardFlow.cardId,
				edgeId,
			})
		} else if (phase === "playing" && canBuild && buildMode === "road") {
			sendAction({ type: "build_road", edgeId })
			setBuildMode(null)
		}
	}

	const errors = (
		<>
			{joinError && (
				<div className="text-destructive-foreground rounded-lg border border-destructive bg-destructive/20 p-3 text-sm">
					{joinError}
				</div>
			)}
			{errorMessage && (
				<div className="text-destructive-foreground rounded-lg border border-destructive bg-destructive/20 p-3 text-sm">
					{errorMessage}
				</div>
			)}
		</>
	)

	const setupCurrentPlayerName = publicState?.players.find(
		p => p.userId === publicState.currentPlayerId,
	)?.displayName

	const rightRailChildren = (
		<>
			{phase === "lobby" && publicState && (
				<>
					<PlayerList
						players={publicState.players}
						userId={userId}
						isHost={isHost}
						phase={phase}
						onKick={id => sendAction({ type: "kick_player", playerId: id })}
					/>
					<LobbyPanel
						isHost={isHost}
						isPublic={publicState.isPublic}
						settings={publicState.settings}
						meReady={me?.ready ?? false}
						canStart={canStart}
						onToggleReady={() => sendAction({ type: "toggle_ready" })}
						onSetVisibility={pub => sendAction({ type: "set_visibility", public: pub })}
						onStart={() => sendAction({ type: "start_game" })}
						onUpdateSettings={s => sendAction({ type: "update_settings", settings: s })}
					/>
				</>
			)}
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
					robberMoveAction={robberMoveAction}
					robberPrompt={robberPrompt}
					onRobberMoveComplete={robberMoveAction.type === "play_knight" ? resetFlow : undefined}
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
				onDevCardConfirm={confirmPlay}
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
			roomName={publicState?.name ?? roomId}
			connected={connected}
			phase={phase}
			errors={joinError || errorMessage ? errors : undefined}
			board={
				<BoardArea
					footer={
						actionBar ??
						(phase === "lobby" ? (
							<p className="pb-4 text-center text-sm text-primary-foreground/60">
								Waiting for host to start the game…
							</p>
						) : undefined)
					}
				>
					{publicState?.board ? (
						<BoardCanvas
							board={publicState.board}
							gameState={publicState}
							onIntersectionClick={handleIntersectionClick}
							onEdgeClick={handleEdgeClick}
							onHexClick={canMoveRobber ? handleHexClick : undefined}
							highlightEdges={setupRoadEdges}
							highlightIntersections={placeableSettlementIntersections}
							selectableIntersections={
								placeableSettlementIntersections.length > 0
									? placeableSettlementIntersections
									: undefined
							}
							selectableEdges={selectableEdges}
							selectableHexes={canMoveRobber ? selectableRobberHexes : undefined}
						/>
					) : (
						<div className="text-sm text-primary-foreground/60">Board loading…</div>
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
