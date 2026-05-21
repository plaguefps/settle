import { createFileRoute, Link } from "@tanstack/react-router"
import { Result } from "better-result"
import { useEffect, useMemo, useState } from "react"
import { BoardCanvas } from "@/components/board/board-canvas"
import { BoardArea } from "@/components/game-room/board-area"
import { GameRoomLayout } from "@/components/game-room/game-room-layout"
import { LobbyPanel } from "@/components/game-room/lobby-panel"
import { PlayerList } from "@/components/game-room/player-list"
import { RightRail } from "@/components/game-room/right-rail"
import { SetupPanel } from "@/components/game-room/setup-panel"
import { TurnPrompt } from "@/components/game-room/turn-prompt"
import { PlayingActionBar } from "@/components/game-room/playing/playing-controls"
import { PlayingSidePanel } from "@/components/game-room/playing/playing-side-panel"
import { useRoomSocket } from "@/hooks/use-room-socket"
import { authClient } from "@/lib/auth-client"
import { getRoomSnapshot, joinRoom } from "@/lib/room-api"
import type { GamePublicState } from "@/game/protocol/messages"
import { getPlayersOnHex, listPlaceableRoadEdges } from "@/game/rules/validators"
import type { GameState } from "@/game/state/types"
import { resourceCount } from "@/game/state/types"
import type { ResourceHand } from "@/game/types"
import { HEX_COUNT, INTERSECTION_EDGES } from "@/game/topology/hexes"

type BuildMode = "road" | "settlement" | "city"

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
	const [buildMode, setBuildMode] = useState<BuildMode | null>(null)
	const [robberHexPick, setRobberHexPick] = useState<number | null>(null)

	useEffect(() => {
		if (!userId || !roomId) return

		let cancelled = false

		async function ensureJoined() {
			const joinResult = await joinRoom(roomId)
			const joinDeserialized = Result.deserialize<{ roomId: string }, { tag: string }>(joinResult)
			if (cancelled) return
			if (Result.isError(joinDeserialized)) {
				const err = joinDeserialized.error as { _tag?: string; tag?: string; message?: string }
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

		ensureJoined()

		return () => {
			cancelled = true
		}
	}, [roomId, userId, setPublicState])

	const phase = publicState?.phase ?? "lobby"
	const isMyTurn = phase === "playing" && publicState?.currentPlayerId === userId
	const pendingDiscard = publicState?.pendingDiscard.includes(userId) ?? false
	const mustResolveRobber =
		(publicState?.pendingDiscard.length ?? 0) > 0 || (publicState?.pendingRobberMove ?? false)
	const canBuild = Boolean(session) && isMyTurn && !pendingDiscard && !mustResolveRobber
	const canMoveRobber =
		isMyTurn &&
		(publicState?.pendingRobberMove ?? false) &&
		(publicState?.pendingDiscard.length ?? 0) === 0

	const selectableRobberHexes = useMemo(() => {
		if (!canMoveRobber || !publicState?.board) return []
		return Array.from({ length: HEX_COUNT }, (_, hexId) => hexId).filter(
			(hexId) => hexId !== publicState.board!.robberHexId,
		)
	}, [canMoveRobber, publicState?.board])

	useEffect(() => {
		if (!canBuild) setBuildMode(null)
	}, [canBuild])

	useEffect(() => {
		if (!canMoveRobber) setRobberHexPick(null)
	}, [canMoveRobber])

	const placeableRoadEdges = useMemo(() => {
		if (!publicState || buildMode !== "road") return []
		return listPlaceableRoadEdges(
			{ roads: publicState.roads, buildings: publicState.buildings },
			userId,
		)
	}, [publicState, buildMode, userId])

	if (!session) {
		return (
			<div className="min-h-screen bg-game-ocean text-primary-foreground flex items-center justify-center">
				<Link to="/" className="text-primary hover:underline">
					Sign in to join
				</Link>
			</div>
		)
	}

	const isHost = publicState?.hostId === userId
	const me = publicState?.players.find((p) => p.userId === userId)
	const allReady = publicState?.players.every((p) => p.ready) ?? false
	const canStart = isHost && allReady && (publicState?.players.length ?? 0) >= 2

	const errorMessage = formatGameError(lastError)
	const hand = (privateState?.hand ?? {}) as ResourceHand

	const isMySetupTurn =
		phase === "setup" && publicState?.currentPlayerId === userId
	const setupPendingIntersection = publicState?.setupPendingIntersection ?? null
	const setupRoadEdges =
		setupPendingIntersection !== null
			? getAdjacentEdges(setupPendingIntersection).filter(
					(edgeId) => !publicState?.roads.some((r) => r.edgeId === edgeId),
				)
			: []

	const stealTargets =
		robberHexPick !== null && publicState
			? stealTargetsOnHex(publicState, robberHexPick, userId)
			: []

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
			sendAction({
				type: "move_robber",
				hexId,
				stealFrom: targets[0]?.userId,
			})
			setRobberHexPick(null)
			return
		}
		setRobberHexPick(hexId)
	}

	const handleEdgeClick = (edgeId: number) => {
		if (phase === "setup" && isMySetupTurn && setupPendingIntersection !== null) {
			sendAction({ type: "setup_place_road", edgeId })
		} else if (phase === "playing" && canBuild && buildMode === "road") {
			sendAction({ type: "build_road", edgeId })
			setBuildMode(null)
		}
	}

	const errors = (
		<>
			{joinError && (
				<div className="bg-destructive/20 border border-destructive rounded-lg p-3 text-sm text-destructive-foreground">
					{joinError}
				</div>
			)}
			{errorMessage && (
				<div className="bg-destructive/20 border border-destructive rounded-lg p-3 text-sm text-destructive-foreground">
					{errorMessage}
				</div>
			)}
		</>
	)

	const setupCurrentPlayerName = publicState?.players.find(
		(p) => p.userId === publicState.currentPlayerId,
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
						onKick={(id) => sendAction({ type: "kick_player", playerId: id })}
					/>
					<LobbyPanel
					isHost={isHost}
					isPublic={publicState.isPublic}
					settings={publicState.settings}
					meReady={me?.ready ?? false}
					canStart={canStart}
					onToggleReady={() => sendAction({ type: "toggle_ready" })}
					onSetVisibility={(pub) => sendAction({ type: "set_visibility", public: pub })}
					onStart={() => sendAction({ type: "start_game" })}
					onUpdateSettings={(s) => sendAction({ type: "update_settings", settings: s })}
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
					pendingDiscard={pendingDiscard}
					hand={hand}
					discardRequired={pendingDiscard ? Math.floor(resourceCount(hand) / 2) : 0}
					canMoveRobber={canMoveRobber}
					robberHexPick={robberHexPick}
					stealTargets={stealTargets}
					onRobberHexPickChange={setRobberHexPick}
					sendAction={sendAction}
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
			/>
		) : phase === "setup" ? (
			<div className="shrink-0 flex items-stretch gap-3 px-4 py-3 border-t border-white/10">
				<div className="flex-1 flex items-center justify-center bg-card rounded-lg shadow-sm border border-white/20">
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
							<p className="text-center text-primary-foreground/60 text-sm pb-4">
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
							selectableEdges={buildMode === "road" ? placeableRoadEdges : undefined}
							selectableHexes={canMoveRobber ? selectableRobberHexes : undefined}
						/>
					) : (
						<div className="text-primary-foreground/60 text-sm">Board loading…</div>
					)}
				</BoardArea>
			}
			rightRail={
				publicState ? (
					<RightRail
						publicState={publicState}
						currentPlayerId={publicState.currentPlayerId}
					>
						{rightRailChildren}
					</RightRail>
				) : (
					<aside className="w-72 shrink-0 self-stretch p-3 bg-game-rail" />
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
	const onHex = getPlayersOnHex({ buildings: publicState.buildings } as GameState, hexId)
	return onHex
		.filter((g) => g.playerId !== thiefId)
		.filter((g) => {
			const count =
				publicState.playerStates.find((p) => p.userId === g.playerId)?.resourceCount ?? 0
			return count > 0
		})
		.map((g) => ({
			userId: g.playerId,
			displayName:
				publicState.players.find((p) => p.userId === g.playerId)?.displayName ?? g.playerId,
		}))
}

function getAdjacentEdges(intersectionId: number): number[] {
	return INTERSECTION_EDGES[intersectionId] ?? []
}

function formatGameError(
	error: {
		tag: string
		needed?: Record<string, number>
		have?: Record<string, number>
		reason?: string
		message?: string
	} | null,
): string | null {
	if (!error) return null
	if (error.tag === "InsufficientResourcesError" && error.needed && error.have) {
		const missing = Object.entries(error.needed)
			.filter(([r, n]) => (error.have![r] ?? 0) < n)
			.map(([r, n]) => `${n} ${r} (have ${error.have![r] ?? 0})`)
		return `Insufficient resources: need ${missing.join(", ")}`
	}
	if (error.tag === "InsufficientPiecesError") {
		const piece = (error as { piece?: string }).piece ?? "piece"
		const available = (error as { available?: number }).available ?? 0
		return `No ${piece} pieces left in your supply (${available} remaining)`
	}
	return String(error.message ?? error.reason ?? error.tag)
}
