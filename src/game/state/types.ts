import type { GameLogEntry } from "../protocol/messages"
import type { BoardSnapshot, GamePublicState, RoomSettings } from "../protocol/messages"
import type { TradeOffer } from "../rules/trade-offer"
import type { BuildingKind, DevCardType, GamePhase, ProductionStock, ResourceHand } from "../types"
import type { InvalidSettingsError } from "@/errors/lobby"
import { Result } from "better-result"
import { initialBankStock } from "../rules/trade"
import { EDGE_INTERSECTIONS, INTERSECTION_EDGES } from "../topology/hexes"
import { emptyHand, initialProductionStock } from "../types"
import { redactActionLogForViewer } from "./game-log"
import { parseRoomSettings } from "./room-settings"

/** One development card in a player's hand. */
export type DevCard = {
	id: string
	type: DevCardType
	playable: boolean
	playedThisTurn?: boolean
}

/** Per-player hidden and scoring state for one seat. */
export type PlayerState = {
	userId: string
	displayName: string
	color: string
	hand: ResourceHand
	devCards: DevCard[]
	knightsPlayed: number
	freeRoads: number
	victoryPointCards: number
	/** Remaining physical pieces this player can place. */
	productionStock: ProductionStock
}

/** Road segment on a board edge. */
export type Road = { edgeId: number; playerId: string }
/** Settlement or city on an intersection. */
export type Building = {
	intersectionId: number
	playerId: string
	kind: BuildingKind
}

export type { TradeOffer } from "../rules/trade-offer"

/** Authoritative in-memory match state for a game room Durable Object. */
export type GameState = {
	phase: GamePhase
	roomId: string
	name: string
	hostId: string
	isPublic: boolean
	settings: RoomSettings
	players: {
		userId: string
		displayName: string
		isHost: boolean
		ready: boolean
		color: string
		isBot?: boolean
	}[]
	playerStates: PlayerState[]
	board: BoardSnapshot | null
	roads: Road[]
	buildings: Building[]
	currentPlayerIndex: number
	setupRound: 1 | 2 | null
	setupStep: number
	/** Player indices in randomized round-1 order; round 2 uses the reverse. */
	setupTurnOrder: number[]
	/** Intersection awaiting a setup road after settlement placement. */
	setupPendingIntersection: number | null
	lastDice: [number, number] | null
	hasRolled: boolean
	hasBuiltThisTurn: boolean
	devCardPlayedThisTurn: boolean
	longestRoadPlayerId: string | null
	largestArmyPlayerId: string | null
	winnerId: string | null
	pendingDiscard: string[]
	/** True after a 7 is rolled until the active player moves the robber. */
	pendingRobberMove: boolean
	/** After Road Building: free roads left to place this turn. */
	roadBuildingPending: { userId: string; buildsRemaining: number } | null
	activeTradeOffers: TradeOffer[]
	bankStock: ResourceHand
	devDeck: DevCardType[]
	seed: number
	actionLog: GameLogEntry[]
	/** Players in the room whose WebSocket is not connected (seat retained). */
	disconnectedUserIds: string[]
	/** Lobby kicks: blocked from rejoining via join RPC until the room is recreated. */
	bannedUserIds: string[]
	/** Unix ms when the active player must roll; cleared after roll. */
	turnRollDeadlineMs: number | null
	/** Unix ms when the active turn auto-ends; set when dice are rolled. */
	turnActionDeadlineMs: number | null
	/** Unix ms for all players to discard after a 7; action timer is frozen meanwhile. */
	turnDiscardDeadlineMs: number | null
	/** Action-phase time left (ms) saved while the discard timer runs. */
	turnActionFrozenRemainingMs: number | null
}

/** Which turn timer is currently driving auto-actions. */
export type TurnTimerKind = "roll" | "action" | "discard"

/** Default seat colors assigned in join order. */
export const PLAYER_COLORS = ["#e74c3c", "#3498db", "#2ecc71", "#f39c12"]

/** Creates a new lobby-phase room with the host as the only player. */
export function createInitialGameState(
	roomId: string,
	name: string,
	hostId: string,
	hostName: string,
	settings: Partial<RoomSettings> | RoomSettings = {},
): Result<GameState, InvalidSettingsError> {
	const parsedSettings = parseRoomSettings(settings)
	if (Result.isError(parsedSettings)) return Result.err(parsedSettings.error)
	return Result.ok({
		phase: "lobby",
		roomId,
		name,
		hostId,
		isPublic: false,
		settings: parsedSettings.value,
		players: [
			{
				userId: hostId,
				displayName: hostName,
				isHost: true,
				ready: false,
				color: PLAYER_COLORS[0]!,
			},
		],
		playerStates: [],
		board: null,
		roads: [],
		buildings: [],
		currentPlayerIndex: 0,
		setupRound: null,
		setupStep: 0,
		setupTurnOrder: [],
		setupPendingIntersection: null,
		lastDice: null,
		hasRolled: false,
		hasBuiltThisTurn: false,
		devCardPlayedThisTurn: false,
		longestRoadPlayerId: null,
		largestArmyPlayerId: null,
		winnerId: null,
		pendingDiscard: [],
		pendingRobberMove: false,
		roadBuildingPending: null,
		activeTradeOffers: [],
		bankStock: initialBankStock(),
		devDeck: [],
		seed: Date.now(),
		actionLog: [],
		disconnectedUserIds: [],
		bannedUserIds: [],
		turnRollDeadlineMs: null,
		turnActionDeadlineMs: null,
		turnDiscardDeadlineMs: null,
		turnActionFrozenRemainingMs: null,
	})
}

/** Unwraps {@link createInitialGameState} for tests and fixtures with known-valid settings. */
export function createInitialGameStateForTest(
	roomId: string,
	name: string,
	hostId: string,
	hostName: string,
	settings: Partial<RoomSettings> | RoomSettings = {},
): GameState {
	const result = createInitialGameState(roomId, name, hostId, hostName, settings)
	if (Result.isError(result)) {
		throw new Error(`Invalid room settings: ${result.error.message}`)
	}
	return result.value
}

/** Builds {@link PlayerState} rows from lobby `players` when a match starts. */
export function initPlayerStates(state: GameState): PlayerState[] {
	return state.players.map((p, i) => ({
		userId: p.userId,
		displayName: p.displayName,
		color: p.color || PLAYER_COLORS[i]!,
		hand: emptyHand(),
		devCards: [],
		knightsPlayed: 0,
		freeRoads: 0,
		victoryPointCards: 0,
		productionStock: initialProductionStock(),
	}))
}

/** Player state for whoever holds the current turn index. */
export function getCurrentPlayer(state: GameState): PlayerState | undefined {
	return state.playerStates[state.currentPlayerIndex]
}

/** Looks up a seat by user id. */
export function getPlayerState(state: GameState, userId: string): PlayerState | undefined {
	return state.playerStates.find(p => p.userId === userId)
}

/** Total cards in a resource hand. */
export function resourceCount(hand: ResourceHand): number {
	return Object.values(hand).reduce((a, b) => a + b, 0)
}

/** Strips secrets and shapes state for WebSocket broadcast to one viewer. */
export function toPublicState(state: GameState, viewerUserId?: string | null): GamePublicState {
	return {
		phase: state.phase,
		roomId: state.roomId,
		name: state.name,
		hostId: state.hostId,
		isPublic: state.isPublic,
		settings: state.settings,
		players: state.players,
		board: state.board,
		roads: state.roads,
		buildings: state.buildings,
		currentPlayerId: state.playerStates[state.currentPlayerIndex]?.userId ?? null,
		setupRound: state.setupRound,
		setupStep: state.setupStep,
		setupTurnOrder: state.setupTurnOrder ?? [],
		setupPendingIntersection: state.setupPendingIntersection ?? null,
		lastDice: state.lastDice,
		longestRoadPlayerId: state.longestRoadPlayerId,
		largestArmyPlayerId: state.largestArmyPlayerId,
		winnerId: state.winnerId,
		pendingDiscard: state.pendingDiscard,
		pendingRobberMove: state.pendingRobberMove ?? false,
		roadBuildingPending: state.roadBuildingPending,
		devCardPlayedThisTurn: state.devCardPlayedThisTurn,
		bankStock: state.bankStock,
		activeTradeOffers: state.activeTradeOffers,
		playerStates: state.playerStates.map(p => {
			const publicVp = computePublicVP(state, p.userId)
			const totalVp = computeTotalVP(state, p.userId)
			const showTrueVp = viewerUserId === p.userId && totalVp > publicVp
			return {
				userId: p.userId,
				displayName: p.displayName,
				color: p.color,
				resourceCount: resourceCount(p.hand),
				devCardCount: p.devCards.filter(c => !c.playedThisTurn).length,
				victoryPoints: publicVp,
				...(showTrueVp ? { trueVictoryPoints: totalVp } : {}),
				knightsPlayed: p.knightsPlayed,
				longestRoad: computeRoadLength(state, p.userId),
			}
		}),
		devCardsRemaining: state.devDeck.length,
		actionLog: redactActionLogForViewer(state.actionLog, viewerUserId),
		disconnectedUserIds: state.disconnectedUserIds ?? [],
		turnDeadlineMs:
			state.phase === "playing"
				? state.pendingDiscard.length > 0 && state.turnDiscardDeadlineMs != null
					? state.turnDiscardDeadlineMs
					: state.hasRolled
						? state.turnActionDeadlineMs
						: state.turnRollDeadlineMs
				: null,
	}
}

/** Hand, dev cards, and supply visible only to `userId`. */
export function toPlayerPrivateState(state: GameState, userId: string) {
	const p = getPlayerState(state, userId)
	if (!p) return null
	return {
		hand: p.hand,
		devCards: p.devCards.map(c => ({
			id: c.id,
			type: c.type,
			playable: c.playable && !c.playedThisTurn,
		})),
		productionStock: p.productionStock,
	}
}

/** Victory points visible to other players (excludes hidden VP dev cards). */
function computePublicVP(state: GameState, userId: string): number {
	let vp = 0
	for (const b of state.buildings) {
		if (b.playerId !== userId) continue
		vp += b.kind === "settlement" ? 1 : 2
	}
	if (state.longestRoadPlayerId === userId) vp += 2
	if (state.largestArmyPlayerId === userId) vp += 2
	return vp
}

function getEdgeEnds(_state: GameState, edgeId: number): [number, number] {
	return EDGE_INTERSECTIONS[edgeId] as [number, number]
}

function getNodeEdges(state: GameState, node: number, userId: string): number[] {
	const edgeIds = INTERSECTION_EDGES[node] ?? []
	return edgeIds.filter(e => state.roads.some(r => r.edgeId === e && r.playerId === userId))
}

/** Longest continuous road network length for `userId` (for longest-road bonus). */
export function computeRoadLength(state: GameState, userId: string): number {
	const playerRoads = state.roads.filter(r => r.playerId === userId).map(r => r.edgeId)
	if (playerRoads.length === 0) return 0

	let maxLen = 0

	const extendFrom = (
		node: number,
		fromEdge: number,
		visitedNodes: Set<number>,
		visitedEdges: Set<number>,
	): number => {
		let best = 0
		for (const e of getNodeEdges(state, node, userId)) {
			if (e === fromEdge || visitedEdges.has(e)) continue
			const [a, b] = getEdgeEnds(state, e)
			const nextNode = a === node ? b : a
			if (visitedNodes.has(nextNode)) continue
			visitedEdges.add(e)
			visitedNodes.add(nextNode)
			best = Math.max(best, 1 + extendFrom(nextNode, e, visitedNodes, visitedEdges))
			visitedNodes.delete(nextNode)
			visitedEdges.delete(e)
		}
		return best
	}

	for (const edgeId of playerRoads) {
		const [a, b] = getEdgeEnds(state, edgeId)
		const visitedEdges = new Set([edgeId])
		const visitedNodes = new Set([a, b])
		const lenFromA = extendFrom(a, edgeId, visitedNodes, visitedEdges)
		const lenFromB = extendFrom(b, edgeId, visitedNodes, visitedEdges)
		maxLen = Math.max(maxLen, lenFromA + 1 + lenFromB)
	}
	return maxLen
}

/** Public VP plus hidden victory-point development cards. */
export function computeTotalVP(state: GameState, userId: string): number {
	const ps = getPlayerState(state, userId)
	return computePublicVP(state, userId) + (ps?.victoryPointCards ?? 0)
}
