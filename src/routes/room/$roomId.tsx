import { createFileRoute, Link } from "@tanstack/react-router"
import { Result } from "better-result"
import { useEffect, useMemo, useState } from "react"
import { BoardCanvas } from "@/components/board/BoardCanvas"
import { GameLog } from "@/components/GameLog"
import { useRoomSocket } from "@/hooks/useRoomSocket"
import { authClient } from "@/lib/auth-client"
import { getRoomSnapshot, joinRoom } from "@/lib/room-api"
import type { GamePublicState } from "@/game/protocol/messages"
import { getPlayersOnHex, listPlaceableRoadEdges } from "@/game/rules/validators"
import type { GameState } from "@/game/state/types"
import { resourceCount } from "@/game/state/types"
import { BUILD_COSTS, emptyHand, hasResources, RESOURCES, type Resource, type ResourceHand } from "@/game/types"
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
			<div className="min-h-screen bg-slate-900 text-white flex items-center justify-center">
				<Link to="/" className="text-amber-400 hover:underline">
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

	return (
		<div className="min-h-screen bg-slate-900 text-white">
			<header className="border-b border-slate-700 px-6 py-4 flex items-center justify-between">
				<div className="flex items-center gap-4">
					<Link to="/" className="text-amber-400 hover:underline text-sm">
						← Lobby
					</Link>
					<h1 className="text-xl font-bold">{publicState?.name ?? roomId}</h1>
					<span
						className={`text-xs px-2 py-1 rounded ${connected ? "bg-green-800" : "bg-red-800"}`}
					>
						{connected ? "Connected" : "Reconnecting…"}
					</span>
				</div>
				<span className="text-slate-400 capitalize">{phase}</span>
			</header>

			<div className="flex flex-col lg:flex-row gap-6 p-6">
				<div className="flex-1">
					{publicState?.board && (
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
					)}
					{phase === "lobby" && (
						<div className="mt-4 text-center text-slate-400">Waiting for host to start the game…</div>
					)}
				</div>

				<aside className="w-full lg:w-80 space-y-4">
					{joinError && (
						<div className="bg-red-900/50 border border-red-600 rounded p-3 text-sm">{joinError}</div>
					)}
					{errorMessage && (
						<div className="bg-red-900/50 border border-red-600 rounded p-3 text-sm">{errorMessage}</div>
					)}

					<PlayerList
						players={publicState?.players ?? []}
						userId={userId}
						isHost={isHost}
						phase={phase}
						onKick={(id) => sendAction({ type: "kick_player", playerId: id })}
					/>

					{publicState && <GameLog state={publicState} />}

					{phase === "lobby" && (
						<LobbyControls
							isHost={isHost}
							isPublic={publicState?.isPublic ?? false}
							settings={publicState?.settings}
							meReady={me?.ready ?? false}
							canStart={canStart}
							onToggleReady={() => sendAction({ type: "toggle_ready" })}
							onSetVisibility={(pub) => sendAction({ type: "set_visibility", public: pub })}
							onStart={() => sendAction({ type: "start_game" })}
							onUpdateSettings={(s) => sendAction({ type: "update_settings", settings: s })}
						/>
					)}

					{phase === "setup" && (
						<SetupControls
							isMyTurn={isMySetupTurn}
							setupRound={publicState?.setupRound ?? null}
							pendingRoad={setupPendingIntersection !== null}
							currentPlayerName={
								publicState?.players.find((p) => p.userId === publicState.currentPlayerId)
									?.displayName
							}
						/>
					)}

					{phase === "playing" && privateState && (
						<GameControls
							publicState={publicState!}
							privateState={privateState}
							userId={userId}
							canBuild={canBuild}
							canMoveRobber={canMoveRobber}
							robberHexPick={robberHexPick}
							onRobberHexPickChange={setRobberHexPick}
							buildMode={buildMode}
							onBuildModeChange={setBuildMode}
							hand={hand}
							sendAction={sendAction}
						/>
					)}
				</aside>
			</div>
		</div>
	)
}

function PlayerList({
	players,
	userId,
	isHost,
	phase,
	onKick,
}: {
	players: { userId: string; displayName: string; isHost: boolean; ready: boolean; color: string }[]
	userId: string
	isHost: boolean
	phase: string
	onKick: (id: string) => void
}) {
	return (
		<div className="bg-slate-800 rounded-lg p-4 space-y-2">
			<h3 className="font-semibold text-sm text-slate-400 uppercase">Players</h3>
			{players.map((p) => (
				<div key={p.userId} className="flex items-center justify-between">
					<div className="flex items-center gap-2">
						<span className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
						<span>{p.displayName}</span>
						{p.isHost && <span className="text-xs text-amber-400">host</span>}
						{phase === "lobby" && p.ready && <span className="text-xs text-green-400">ready</span>}
					</div>
					{isHost && p.userId !== userId && phase === "lobby" && (
						<button type="button" onClick={() => onKick(p.userId)} className="text-xs text-red-400">
							kick
						</button>
					)}
				</div>
			))}
		</div>
	)
}

function SetupControls({
	isMyTurn,
	setupRound,
	pendingRoad,
	currentPlayerName,
}: {
	isMyTurn: boolean
	setupRound: number | null
	pendingRoad: boolean
	currentPlayerName?: string
}) {
	if (!isMyTurn) {
		return (
			<div className="bg-slate-800 rounded-lg p-4 text-sm text-slate-400">
				{currentPlayerName
					? `Waiting for ${currentPlayerName} to place…`
					: "Waiting for another player to place…"}
			</div>
		)
	}
	return (
		<div className="bg-slate-800 rounded-lg p-4 space-y-2">
			<h3 className="font-semibold text-sm text-slate-400 uppercase">
				Setup {setupRound === 2 ? "(round 2 — reverse order)" : "(round 1)"}
			</h3>
			<p className="text-sm text-amber-300">
				{pendingRoad
					? "Click a highlighted edge to place your road."
					: "Click an intersection to place your settlement."}
			</p>
			{setupRound === 2 && !pendingRoad && (
				<p className="text-xs text-slate-400">
					Round 2 goes in reverse order. You receive resources from the hexes touching this
					settlement.
				</p>
			)}
		</div>
	)
}

function LobbyControls({
	isHost,
	isPublic,
	settings,
	meReady,
	canStart,
	onToggleReady,
	onSetVisibility,
	onStart,
	onUpdateSettings,
}: {
	isHost: boolean
	isPublic: boolean
	settings?: { boardMode: string; victoryPoints: number; turnTimerSeconds: number }
	meReady: boolean
	canStart: boolean
	onToggleReady: () => void
	onSetVisibility: (pub: boolean) => void
	onStart: () => void
	onUpdateSettings: (s: Partial<{ boardMode: "standard_spiral" | "random"; victoryPoints: number }>) => void
}) {
	return (
		<div className="bg-slate-800 rounded-lg p-4 space-y-3">
			<h3 className="font-semibold text-sm text-slate-400 uppercase">Lobby</h3>
			<button
				type="button"
				onClick={onToggleReady}
				className={`w-full py-2 rounded font-medium ${meReady ? "bg-green-700" : "bg-slate-600 hover:bg-slate-500"}`}
			>
				{meReady ? "Ready ✓" : "Ready up"}
			</button>
			{isHost && (
				<>
					<label className="flex items-center gap-2 text-sm">
						<input
							type="checkbox"
							checked={isPublic}
							onChange={(e) => onSetVisibility(e.target.checked)}
						/>
						Public room
					</label>
					<select
						value={settings?.boardMode ?? "standard_spiral"}
						onChange={(e) =>
							onUpdateSettings({ boardMode: e.target.value as "standard_spiral" | "random" })
						}
						className="w-full px-3 py-2 rounded bg-slate-700 text-sm"
					>
						<option value="standard_spiral">Standard board</option>
						<option value="random">Random board</option>
					</select>
					<button
						type="button"
						onClick={onStart}
						disabled={!canStart}
						className="w-full py-2 bg-amber-500 text-slate-900 font-semibold rounded disabled:opacity-40"
					>
						Start Game
					</button>
					{!canStart && <p className="text-xs text-slate-400">Need 2+ players, all ready</p>}
				</>
			)}
		</div>
	)
}

function GameControls({
	publicState,
	privateState,
	userId,
	canBuild,
	canMoveRobber,
	robberHexPick,
	onRobberHexPickChange,
	buildMode,
	onBuildModeChange,
	hand,
	sendAction,
}: {
	publicState: NonNullable<ReturnType<typeof useRoomSocket>["publicState"]>
	privateState: {
		hand: Record<string, number>
		devCards: { id: string; type: string; playable: boolean }[]
		productionStock: { roads: number; settlements: number; cities: number }
	}
	userId: string
	canBuild: boolean
	canMoveRobber: boolean
	robberHexPick: number | null
	onRobberHexPickChange: (hexId: number | null) => void
	buildMode: BuildMode | null
	onBuildModeChange: (mode: BuildMode | null) => void
	hand: ResourceHand
	sendAction: ReturnType<typeof useRoomSocket>["sendAction"]
}) {
	const isMyTurn = publicState.currentPlayerId === userId
	const pendingDiscard = publicState.pendingDiscard.includes(userId)
	const mustResolveRobber =
		publicState.pendingDiscard.length > 0 || publicState.pendingRobberMove
	const hasRolled = publicState.lastDice !== null
	const discardRequired = pendingDiscard ? Math.floor(resourceCount(hand) / 2) : 0
	const stock = privateState.productionStock
	const canAffordRoad = hasResources(hand, BUILD_COSTS.road)
	const canAffordSettlement = hasResources(hand, BUILD_COSTS.settlement)
	const canAffordCity = hasResources(hand, BUILD_COSTS.city)
	const hasRoadPieces = stock.roads > 0
	const hasSettlementPieces = stock.settlements > 0
	const hasCityPieces = stock.cities > 0
	const devCardsInBank = publicState.devCardsRemaining ?? 0
	const hasSettlementToUpgrade = publicState.buildings.some(
		(b) => b.playerId === userId && b.kind === "settlement",
	)

	function toggleBuildMode(mode: BuildMode) {
		onBuildModeChange(buildMode === mode ? null : mode)
	}

	return (
		<div className="bg-slate-800 rounded-lg p-4 space-y-3">
			<h3 className="font-semibold text-sm text-slate-400 uppercase">Your Resources</h3>
			<div className="grid grid-cols-2 gap-1 text-sm">
				{RESOURCES.map((r) => (
					<div key={r} className="flex justify-between">
						<span className="capitalize">{r}</span>
						<span>{privateState.hand[r] ?? 0}</span>
					</div>
				))}
			</div>

			{publicState.lastDice && (
				<p className="text-sm">
					Dice: {publicState.lastDice[0]} + {publicState.lastDice[1]} ={" "}
					{publicState.lastDice[0] + publicState.lastDice[1]}
				</p>
			)}

			{canBuild && hasRolled && (
				<div className="space-y-2">
					<p className="text-xs text-slate-400 uppercase tracking-wide">Build</p>
					<button
						type="button"
						onClick={() => toggleBuildMode("road")}
						disabled={!canAffordRoad || !hasRoadPieces}
						className={`w-full py-2 rounded text-sm ${buildMode === "road" ? "bg-amber-500 text-slate-900" : "bg-amber-700/80"} disabled:opacity-40`}
					>
						Road ({stock.roads} left)
					</button>
					<button
						type="button"
						onClick={() => toggleBuildMode("settlement")}
						disabled={!canAffordSettlement || !hasSettlementPieces}
						className={`w-full py-2 rounded text-sm ${buildMode === "settlement" ? "bg-amber-500 text-slate-900" : "bg-amber-800/80"} disabled:opacity-40`}
					>
						Settlement ({stock.settlements} left)
					</button>
					<button
						type="button"
						onClick={() => toggleBuildMode("city")}
						disabled={!canAffordCity || !hasSettlementToUpgrade || !hasCityPieces}
						className={`w-full py-2 rounded text-sm ${buildMode === "city" ? "bg-amber-500 text-slate-900" : "bg-amber-900/80"} disabled:opacity-40`}
					>
						City ({stock.cities} left)
					</button>
					{buildMode === "road" && (
						<p className="text-xs text-amber-300">Click a highlighted edge on the board.</p>
					)}
					{buildMode === "settlement" && (
						<p className="text-xs text-amber-300">Click an intersection on the board.</p>
					)}
					{buildMode === "city" && (
						<p className="text-xs text-amber-300">Click one of your settlements to upgrade.</p>
					)}
				</div>
			)}

			{isMyTurn && !pendingDiscard && !mustResolveRobber && (
				<div className="space-y-2">
					{!hasRolled && (
						<button
							type="button"
							onClick={() => sendAction({ type: "roll_dice" })}
							className="w-full py-2 bg-blue-600 rounded text-sm"
						>
							Roll Dice
						</button>
					)}
					<button
						type="button"
						onClick={() => sendAction({ type: "buy_dev_card" })}
						disabled={!hasResources(hand, BUILD_COSTS.devCard) || devCardsInBank === 0}
						className="w-full py-2 bg-purple-600 rounded text-sm disabled:opacity-40"
					>
						Buy Dev Card ({devCardsInBank} in bank)
					</button>
					<button
						type="button"
						onClick={() => {
							onBuildModeChange(null)
							sendAction({ type: "end_turn" })
						}}
						className="w-full py-2 bg-slate-600 rounded text-sm"
					>
						End Turn
					</button>
				</div>
			)}

			{pendingDiscard && (
				<DiscardPanel
					hand={hand}
					required={discardRequired}
					onConfirm={(cards) => sendAction({ type: "discard", cards })}
				/>
			)}

			{isMyTurn && publicState.pendingRobberMove && publicState.pendingDiscard.length > 0 && (
				<p className="text-xs text-amber-400">Waiting for players to discard before moving the robber…</p>
			)}

			{canMoveRobber && (
				<div className="space-y-2">
					<p className="text-xs text-amber-400">Move the robber — click a highlighted hex on the board</p>
					{robberHexPick !== null && (
						<div className="space-y-1">
							<p className="text-xs text-slate-400">Steal from:</p>
							{stealTargetsOnHex(publicState, robberHexPick, userId).map((target) => (
								<button
									key={target.userId}
									type="button"
									onClick={() => {
										sendAction({
											type: "move_robber",
											hexId: robberHexPick,
											stealFrom: target.userId,
										})
										onRobberHexPickChange(null)
									}}
									className="w-full py-2 bg-red-800/80 rounded text-sm"
								>
									{target.displayName}
								</button>
							))}
							<button
								type="button"
								onClick={() => onRobberHexPickChange(null)}
								className="w-full py-1 text-xs text-slate-400 hover:text-slate-200"
							>
								Cancel
							</button>
						</div>
					)}
				</div>
			)}

			{publicState.winnerId && (
				<p className="text-amber-400 font-bold">
					{publicState.winnerId === userId ? "You win!" : "Game over"}
				</p>
			)}
		</div>
	)
}


function DiscardPanel({
	hand,
	required,
	onConfirm,
}: {
	hand: ResourceHand
	required: number
	onConfirm: (cards: Record<Resource, number>) => void
}) {
	const [selected, setSelected] = useState<ResourceHand>(() => emptyHand())
	const selectedTotal = resourceCount(selected)

	function adjust(resource: Resource, delta: number) {
		setSelected((prev) => {
			const next = { ...prev }
			const max = hand[resource]
			next[resource] = Math.max(0, Math.min(max, (prev[resource] ?? 0) + delta))
			return next
		})
	}

	return (
		<div className="space-y-2 border border-red-600/50 rounded p-3">
			<p className="text-sm text-red-300">
				Discard {required} cards ({selectedTotal}/{required} selected)
			</p>
			{RESOURCES.map((r) =>
				hand[r] > 0 ? (
					<div key={r} className="flex items-center justify-between text-sm">
						<span className="capitalize">{r}</span>
						<div className="flex items-center gap-2">
							<button
								type="button"
								onClick={() => adjust(r, -1)}
								disabled={(selected[r] ?? 0) <= 0}
								className="w-7 h-7 rounded bg-slate-600 disabled:opacity-40"
							>
								−
							</button>
							<span className="w-6 text-center">{selected[r] ?? 0}</span>
							<button
								type="button"
								onClick={() => adjust(r, 1)}
								disabled={(selected[r] ?? 0) >= hand[r] || selectedTotal >= required}
								className="w-7 h-7 rounded bg-slate-600 disabled:opacity-40"
							>
								+
							</button>
						</div>
					</div>
				) : null,
			)}
			<button
				type="button"
				onClick={() => onConfirm(selected)}
				disabled={selectedTotal !== required}
				className="w-full py-2 bg-red-700 rounded text-sm disabled:opacity-40"
			>
				Confirm discard
			</button>
		</div>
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

function formatGameError(error: { tag: string; needed?: Record<string, number>; have?: Record<string, number>; reason?: string; message?: string } | null): string | null {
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
