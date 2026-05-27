import type { GameAction } from "../protocol/messages"
import type { AppError } from "@/errors"
import { Result } from "better-result"
import {
	insufficientPiecesError,
	insufficientResourcesError,
	invalidActionError,
	type InsufficientPiecesError,
	type InsufficientResourcesError,
	type InvalidActionError,
	type NotYourTurnError,
	notYourTurnError,
	type WrongPhaseError,
	wrongPhaseError,
} from "@/errors/game"
import { minPlayersError, type MinPlayersError, NotHostError, NotReadyError } from "@/errors/lobby"
import { generateBoard } from "../board/generate"
import { rollTwoDice } from "../dice"
import { applyDiceProduction, resourceCountInRecord } from "../rules/bank-production"
import {
	initialBankStock,
	canConfirmTrade,
	isEligibleTradeResponder,
	removeFullyDeclinedOffers,
	removeOffersForPlayer,
	sumHand,
	TRADE_OFFER_TIMEOUT_MS,
	validateBankTrade,
} from "../rules/trade"
import { canBuildRoad, canBuildSettlement, productionForHex } from "../rules/validators"
import {
	appendActivatedDevCard,
	appendLog,
	appendTurnSeparator,
	toResourceRecord,
} from "../state/game-log"
import {
	computeRoadLength,
	computeTotalVP,
	createInitialGameState,
	getCurrentPlayer,
	getPlayerState,
	initPlayerStates,
	PLAYER_COLORS,
	type GameState,
	type PlayerState,
	type TradeOffer,
} from "../state/types"
import { INTERSECTION_HEXES } from "../topology/hexes"
import {
	applyTurnTimerAfterAction,
	beginDiscardPhase,
	clearTurnTimers,
	withActionTimer,
	withRollTimer,
} from "../turn-timer"
import {
	addResources,
	BUILD_COSTS,
	creditBank,
	debitBank,
	DEV_CARD_DECK,
	DEFAULT_VP_TO_WIN,
	LARGEST_ARMY_MIN,
	LONGEST_ROAD_MIN,
	MIN_PLAYERS,
	RESOURCES,
	subtractResources,
	hasResources,
	pieceProductionKey,
	type DevCardType,
	type Piece,
	type Resource,
	type ResourceHand,
} from "../types"

function hasPiece(ps: PlayerState, piece: Piece): boolean {
	return ps.productionStock[pieceProductionKey(piece)] > 0
}

function consumePiece(ps: PlayerState, piece: Piece): PlayerState {
	const key = pieceProductionKey(piece)
	return {
		...ps,
		productionStock: { ...ps.productionStock, [key]: ps.productionStock[key] - 1 },
	}
}

function pieceStock(ps: PlayerState, piece: Piece): number {
	return ps.productionStock[pieceProductionKey(piece)]
}

function insufficientPiecesForPlayer(piece: Piece, ps: PlayerState) {
	return insufficientPiecesError(piece, pieceStock(ps, piece))
}

function returnSettlementPiece(ps: PlayerState): PlayerState {
	const key = pieceProductionKey("settlement")
	return {
		...ps,
		productionStock: {
			...ps.productionStock,
			[key]: pieceStock(ps, "settlement") + 1,
		},
	}
}

export function applyAction(
	state: GameState,
	action: GameAction,
	playerId: string,
): Result<GameState, AppError> {
	const stateBefore = state
	const result = applyActionInner(state, action, playerId)
	if (Result.isError(result)) return result
	if (result.value.phase !== "playing") return result
	const timerActions = new Set<GameAction["type"]>(["heartbeat", "reconnect"])
	if (timerActions.has(action.type)) return result
	const withTimer = applyTurnTimerAfterAction(result.value, action, stateBefore)
	return Result.ok(tryAutoEndTurnForVictory(withTimer))
}

function applyActionInner(
	state: GameState,
	action: GameAction,
	playerId: string,
): Result<GameState, AppError> {
	switch (action.type) {
		case "toggle_ready":
			return handleToggleReady(state, playerId)
		case "set_visibility":
			return handleSetVisibility(state, playerId, action.public)
		case "update_settings":
			return handleUpdateSettings(state, playerId, action.settings)
		case "kick_player":
			return handleKick(state, playerId, action.playerId)
		case "start_game":
			return handleStartGame(state, playerId)
		case "setup_build_settlement":
			return handleSetupBuildSettlement(state, playerId, action.intersectionId)
		case "setup_build_road":
			return handleSetupBuildRoad(state, playerId, action.edgeId)
		case "roll_dice":
			return handleRollDice(state, playerId)
		case "end_turn":
			return handleEndTurn(state, playerId)
		case "build_road":
			return handleBuildRoad(state, playerId, action.edgeId)
		case "build_settlement":
			return handleBuildSettlement(state, playerId, action.intersectionId)
		case "build_city":
			return handleBuildCity(state, playerId, action.intersectionId)
		case "buy_dev_card":
			return handleBuyDevCard(state, playerId)
		case "activate_knight":
			return handleActivateKnight(state, playerId, action.cardId)
		case "play_road_building":
			return handlePlayRoadBuilding(state, playerId, action.cardId, action.edgeId)
		case "place_road_building":
			return handlePlaceRoadBuilding(state, playerId, action.edgeId)
		case "play_year_of_plenty":
			return handlePlayYearOfPlenty(state, playerId, action.cardId, action.resources)
		case "play_monopoly":
			return handlePlayMonopoly(state, playerId, action.cardId, action.resource)
		case "move_robber":
			return handleMoveRobber(state, playerId, action.hexId, action.stealFrom)
		case "discard":
			return handleDiscard(state, playerId, action.cards)
		case "bank_trade":
			return handleBankTrade(state, playerId, action.give, action.receive)
		case "offer_trade":
			return handleOfferTrade(
				state,
				playerId,
				action.offer,
				action.request,
				action.offerAny,
				action.requestAny,
				action.targetId,
			)
		case "counter_trade":
			return handleCounterTrade(
				state,
				playerId,
				action.parentOfferId,
				action.offer,
				action.request,
				action.offerAny,
				action.requestAny,
			)
		case "accept_trade":
			return handleAcceptTrade(state, playerId, action.offerId, action.give)
		case "confirm_trade":
			return handleConfirmTrade(state, playerId, action.offerId, action.withPlayerId)
		case "reject_trade":
			return handleRejectTrade(state, playerId, action.offerId)
		case "cancel_trade":
			return handleCancelTrade(state, playerId, action.offerId)
		case "heartbeat":
		case "reconnect":
			return Result.ok(state)
		default:
			return Result.err(
				invalidActionError({
					action: (action as { type: string }).type,
					reason: "Unknown action",
					phase: state.phase,
				}),
			)
	}
}

function handleToggleReady(
	state: GameState,
	playerId: string,
): Result<GameState, InvalidActionError> {
	if (state.phase !== "lobby") {
		return Result.err(
			invalidActionError({
				action: "toggle_ready",
				reason: "Not in lobby",
				phase: state.phase,
			}),
		)
	}
	return Result.ok({
		...state,
		players: state.players.map(p => (p.userId === playerId ? { ...p, ready: !p.ready } : p)),
	})
}

function handleSetVisibility(
	state: GameState,
	playerId: string,
	isPublic: boolean,
): Result<GameState, NotHostError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can change visibility" }))
	}
	return Result.ok({ ...state, isPublic })
}

function handleUpdateSettings(
	state: GameState,
	playerId: string,
	settings: Partial<GameState["settings"]>,
): Result<GameState, NotHostError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can change settings" }))
	}
	return Result.ok({ ...state, settings: { ...state.settings, ...settings } })
}

function handleKick(
	state: GameState,
	playerId: string,
	targetId: string,
): Result<GameState, NotHostError | InvalidActionError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can kick" }))
	}
	if (state.phase !== "lobby") {
		return Result.err(
			invalidActionError({ action: "kick_player", reason: "Game started", phase: state.phase }),
		)
	}
	return Result.ok({
		...state,
		players: state.players.filter(p => p.userId !== targetId),
		disconnectedUserIds: state.disconnectedUserIds.filter(id => id !== targetId),
	})
}

function handleStartGame(
	state: GameState,
	playerId: string,
): Result<GameState, NotHostError | NotReadyError | MinPlayersError | InvalidActionError> {
	if (playerId !== state.hostId) {
		return Result.err(new NotHostError({ message: "Only host can start" }))
	}
	if (state.phase !== "lobby") {
		return Result.err(
			invalidActionError({
				action: "start_game",
				reason: "Already started",
				phase: state.phase,
			}),
		)
	}
	if (state.players.length < MIN_PLAYERS) {
		return Result.err(minPlayersError(state.players.length, MIN_PLAYERS))
	}
	if (!state.players.every(p => p.ready)) {
		return Result.err(new NotReadyError({ message: "All players must be ready" }))
	}

	const seed = Date.now()
	const boardResult = generateBoard(seed)
	if (Result.isError(boardResult)) {
		return Result.err(
			invalidActionError({
				action: "start_game",
				reason: boardResult.error.reason,
				phase: state.phase,
			}),
		)
	}

	const playerStates = initPlayerStates(state)
	const shuffledDeck = shuffle([...DEV_CARD_DECK], seed)
	const setupTurnOrder = shuffle(
		Array.from({ length: state.players.length }, (_, i) => i),
		seed + 1,
	)

	return Result.ok({
		...state,
		phase: "setup",
		playerStates,
		board: boardResult.value,
		setupRound: 1,
		setupStep: 0,
		setupTurnOrder,
		setupPendingIntersection: null,
		currentPlayerIndex: setupTurnOrder[0] ?? 0,
		devDeck: shuffledDeck,
		seed,
		hasRolled: false,
	})
}

function setupOrder(state: GameState): number[] {
	const n = state.players.length
	const round1 =
		state.setupTurnOrder.length === n
			? state.setupTurnOrder
			: Array.from({ length: n }, (_, i) => i)
	if (state.setupRound === 1) {
		return round1
	}
	return [...round1].reverse()
}

function currentSetupPlayerIndex(state: GameState): number {
	return setupOrder(state)[state.setupStep] ?? 0
}

function assertSetupTurn(
	state: GameState,
	playerId: string,
): Result<{ order: number[]; currentIdx: number }, WrongPhaseError | NotYourTurnError> {
	if (state.phase !== "setup") {
		return Result.err(wrongPhaseError("setup", state.phase))
	}
	const currentIdx = currentSetupPlayerIndex(state)
	if (state.playerStates[currentIdx]?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	return Result.ok({ order: setupOrder(state), currentIdx })
}

type PlayingTurnContext = { state: GameState; ps: PlayerState }

function assertPlayingTurn(
	state: GameState,
	playerId: string,
	action: string,
): Result<PlayingTurnContext, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const ps = getPlayerState(state, playerId)
	if (!ps || getCurrentPlayer(state)?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	const blocked = robberBlocksTurnActions(state)
	if (blocked) {
		return Result.err(invalidActionError({ action, reason: blocked, phase: state.phase }))
	}
	return Result.ok({ state, ps })
}

function withPlayingTurn(
	state: GameState,
	playerId: string,
	action: string,
	fn: (ctx: PlayingTurnContext) => Result<GameState, AppError>,
): Result<GameState, AppError> {
	const played = assertPlayingTurn(state, playerId, action)
	if (Result.isError(played)) return Result.err(played.error)
	return fn(played.value)
}

function handleSetupBuildSettlement(
	state: GameState,
	playerId: string,
	intersectionId: number,
): Result<
	GameState,
	WrongPhaseError | NotYourTurnError | InvalidActionError | InsufficientPiecesError
> {
	const turn = assertSetupTurn(state, playerId)
	if (Result.isError(turn)) return Result.err(turn.error)

	if (state.setupPendingIntersection !== null) {
		return Result.err(
			invalidActionError({
				action: "setup_build_settlement",
				reason: "Build your road first",
				phase: state.phase,
			}),
		)
	}

	const ps = getPlayerState(state, playerId)
	if (!ps) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!hasPiece(ps, "settlement")) {
		return Result.err(insufficientPiecesForPlayer("settlement", ps))
	}

	const settlementCheck = canBuildSettlement(state, intersectionId, playerId, true)
	if (Result.isError(settlementCheck)) {
		return Result.err(
			invalidActionError({
				action: "setup_build_settlement",
				reason: settlementCheck.error.reason,
				phase: state.phase,
			}),
		)
	}

	let next: GameState = {
		...state,
		buildings: [...state.buildings, { intersectionId, playerId, kind: "settlement" as const }],
		setupPendingIntersection: intersectionId,
		currentPlayerIndex: turn.value.currentIdx,
		playerStates: state.playerStates.map(p =>
			p.userId === playerId ? consumePiece(p, "settlement") : p,
		),
	}
	next = appendLog(next, { kind: "built", userId: playerId, piece: "settlement" })

	if (state.setupRound === 2) {
		next = dealStartingResources(next, playerId, intersectionId)
	}

	return Result.ok(next)
}

function handleSetupBuildRoad(
	state: GameState,
	playerId: string,
	edgeId: number,
): Result<
	GameState,
	WrongPhaseError | NotYourTurnError | InvalidActionError | InsufficientPiecesError
> {
	const turn = assertSetupTurn(state, playerId)
	if (Result.isError(turn)) return Result.err(turn.error)

	const intersectionId = state.setupPendingIntersection
	if (intersectionId === null) {
		return Result.err(
			invalidActionError({
				action: "setup_build_road",
				reason: "Build a settlement first",
				phase: state.phase,
			}),
		)
	}

	const ps = getPlayerState(state, playerId)
	if (!ps) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!hasPiece(ps, "road")) {
		return Result.err(insufficientPiecesForPlayer("road", ps))
	}

	const roadCheck = canBuildRoad(state, edgeId, playerId, true, intersectionId)
	if (Result.isError(roadCheck)) {
		return Result.err(
			invalidActionError({
				action: "setup_build_road",
				reason: roadCheck.error.reason,
				phase: state.phase,
			}),
		)
	}

	let next: GameState = {
		...state,
		roads: [...state.roads, { edgeId, playerId }],
		setupPendingIntersection: null,
		playerStates: state.playerStates.map(p =>
			p.userId === playerId ? consumePiece(p, "road") : p,
		),
	}

	const n = state.players.length
	let nextStep = state.setupStep + 1
	let nextRound = state.setupRound!

	if (nextStep >= n) {
		if (nextRound === 1) {
			nextRound = 2
			nextStep = 0
		} else {
			if (nextStep + 1 >= n) {
				const firstPlayer = next.setupTurnOrder[0] ?? 0
				let finished = appendLog(next, { kind: "built", userId: playerId, piece: "road" })
				finished = appendTurnSeparator(finished)
				return Result.ok(
					withRollTimer({
						...finished,
						phase: "playing",
						setupRound: null,
						setupStep: 0,
						setupPendingIntersection: null,
						currentPlayerIndex: firstPlayer,
						hasRolled: false,
						bankStock: finished.bankStock ?? initialBankStock(),
					}),
				)
			}
			nextStep = 0
		}
	}

	let stepped: GameState = appendLog(next, { kind: "built", userId: playerId, piece: "road" })
	stepped = appendTurnSeparator(stepped)
	stepped = {
		...stepped,
		setupRound: nextRound as 1 | 2,
		setupStep: nextStep,
	}

	return Result.ok({
		...stepped,
		currentPlayerIndex: currentSetupPlayerIndex(stepped),
	})
}

function dealStartingResources(
	state: GameState,
	playerId: string,
	intersectionId: number,
): GameState {
	if (state.setupRound !== 2) return state
	const hexes = state.board?.hexes ?? []
	const touching = INTERSECTION_HEXES[intersectionId] ?? []
	const ps = getPlayerState(state, playerId)
	if (!ps) return state

	let bankStock = { ...state.bankStock }
	const granted: Partial<ResourceHand> = {}
	let hadShortfall = false

	for (const hexId of touching) {
		const terrain = hexes[hexId]?.terrain
		if (!terrain || terrain === "desert") continue
		const res = productionForHex(terrain)
		if (!res) continue
		if ((bankStock[res] ?? 0) < 1) {
			hadShortfall = true
			continue
		}
		bankStock = debitBank(bankStock, { [res]: 1 })
		granted[res] = (granted[res] ?? 0) + 1
	}

	let next: GameState = {
		...state,
		bankStock,
		playerStates: state.playerStates.map(p =>
			p.userId === playerId ? { ...p, hand: addResources(p.hand, granted) } : p,
		),
	}
	if (hadShortfall) {
		next = appendLog(next, { kind: "insufficient_stock" })
	}
	if (resourceCountInRecord(granted) > 0) {
		next = appendLog(next, {
			kind: "got_resources",
			userId: playerId,
			resources: toResourceRecord(granted),
			source: "setup",
		})
	}
	return next
}

function handleRollDice(
	state: GameState,
	playerId: string,
): Result<GameState, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const current = getCurrentPlayer(state)
	if (!current || current.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	if (state.hasRolled) {
		return Result.err(
			invalidActionError({ action: "roll_dice", reason: "Already rolled", phase: state.phase }),
		)
	}
	if (state.pendingDiscard.length > 0) {
		return Result.err(
			invalidActionError({
				action: "roll_dice",
				reason: "Pending discards",
				phase: state.phase,
			}),
		)
	}

	const dice = rollTwoDice()
	const total = dice[0] + dice[1]

	let next: GameState = {
		...state,
		lastDice: dice,
		hasRolled: true,
		hasBuiltThisTurn: false,
		devCardPlayedThisTurn: false,
	}

	next = appendLog(next, { kind: "rolled", userId: playerId, dice })

	if (total === 7) {
		const toDiscard: string[] = []
		for (const p of next.playerStates) {
			const count = Object.values(p.hand).reduce((a, b) => a + b, 0)
			if (count > 7) toDiscard.push(p.userId)
		}
		next = { ...next, pendingDiscard: toDiscard, pendingRobberMove: true }
		next = withActionTimer(next)
		if (toDiscard.length > 0) {
			next = beginDiscardPhase(next)
		}
		return Result.ok(next)
	}

	const {
		state: afterProd,
		grants,
		hadShortfall,
		robberBlockedHexIds,
	} = applyDiceProduction(next, total)
	next = afterProd
	for (const hexId of robberBlockedHexIds) {
		next = appendLog(next, { kind: "robber_blocked_production", hexId })
	}
	if (hadShortfall) {
		next = appendLog(next, { kind: "insufficient_stock" })
	}
	for (const [grantPlayerId, resources] of grants) {
		if (resourceCountInRecord(resources) > 0) {
			next = appendLog(next, {
				kind: "got_resources",
				userId: grantPlayerId,
				resources: toResourceRecord(resources),
				source: "dice",
			})
		}
	}
	return Result.ok(withActionTimer(next))
}

function handleEndTurn(
	state: GameState,
	playerId: string,
): Result<GameState, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const current = getCurrentPlayer(state)
	if (!current || current.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!state.hasRolled) {
		return Result.err(
			invalidActionError({ action: "end_turn", reason: "Must roll first", phase: state.phase }),
		)
	}
	if (state.pendingDiscard.length > 0) {
		return Result.err(
			invalidActionError({
				action: "end_turn",
				reason: "Pending discards",
				phase: state.phase,
			}),
		)
	}
	if (state.pendingRobberMove ?? false) {
		return Result.err(
			invalidActionError({
				action: "end_turn",
				reason: "Must move robber",
				phase: state.phase,
			}),
		)
	}
	if (state.roadBuildingPending?.userId === playerId) {
		return Result.err(
			invalidActionError({
				action: "end_turn",
				reason: "Must build Road Building roads",
				phase: state.phase,
			}),
		)
	}

	return Result.ok(advanceTurnAfterPlayerEnd(state, playerId))
}

function buildPlayingRoad(
	state: GameState,
	playerId: string,
	edgeId: number,
	errorAction: "build_road" | "play_road_building" | "place_road_building",
): Result<GameState, AppError> {
	const ps = getPlayerState(state, playerId)
	if (!ps) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!hasPiece(ps, "road")) {
		return Result.err(insufficientPiecesForPlayer("road", ps))
	}

	const check = canBuildRoad(state, edgeId, playerId, false)
	if (Result.isError(check)) {
		return Result.err(
			invalidActionError({
				action: errorAction,
				reason: check.error.reason,
				phase: state.phase,
			}),
		)
	}

	let next: GameState = {
		...state,
		roads: [...state.roads, { edgeId, playerId }],
		playerStates: state.playerStates.map(p =>
			p.userId === playerId ? consumePiece(p, "road") : p,
		),
	}
	next = appendLog(next, { kind: "built", userId: playerId, piece: "road" })
	return Result.ok(next)
}

function handleBuildRoad(
	state: GameState,
	playerId: string,
	edgeId: number,
): Result<GameState, AppError> {
	return withPlayingTurn(state, playerId, "build_road", ({ state, ps }) => {
		const free = ps.freeRoads > 0
		if (!free && !hasResources(ps.hand, BUILD_COSTS.road)) {
			return Result.err(insufficientResourcesError(BUILD_COSTS.road, ps.hand))
		}

		const built = buildPlayingRoad(state, playerId, edgeId, "build_road")
		if (Result.isError(built)) return built

		let next: GameState = {
			...built.value,
			playerStates: built.value.playerStates.map(p => {
				if (p.userId !== playerId) return p
				return {
					...p,
					hand: free ? p.hand : subtractResources(p.hand, BUILD_COSTS.road),
					freeRoads: free ? p.freeRoads - 1 : p.freeRoads,
				}
			}),
			bankStock: free ? built.value.bankStock : creditBank(built.value.bankStock, BUILD_COSTS.road),
		}
		next = updateBonuses(next)
		return Result.ok(next)
	})
}

function handleBuildSettlement(
	state: GameState,
	playerId: string,
	intersectionId: number,
): Result<GameState, AppError> {
	return withPlayingTurn(state, playerId, "build_settlement", ({ state, ps }) => {
		if (!hasResources(ps.hand, BUILD_COSTS.settlement)) {
			return Result.err(insufficientResourcesError(BUILD_COSTS.settlement, ps.hand))
		}
		if (!hasPiece(ps, "settlement")) {
			return Result.err(insufficientPiecesForPlayer("settlement", ps))
		}
		const check = canBuildSettlement(state, intersectionId, playerId, false)
		if (Result.isError(check)) {
			return Result.err(
				invalidActionError({
					action: "build_settlement",
					reason: check.error.reason,
					phase: state.phase,
				}),
			)
		}

		let next: GameState = {
			...state,
			buildings: [...state.buildings, { intersectionId, playerId, kind: "settlement" }],
			bankStock: creditBank(state.bankStock, BUILD_COSTS.settlement),
			playerStates: state.playerStates.map(p => {
				if (p.userId !== playerId) return p
				const withPiece = consumePiece(p, "settlement")
				return { ...withPiece, hand: subtractResources(withPiece.hand, BUILD_COSTS.settlement) }
			}),
		}
		next = appendLog(next, { kind: "built", userId: playerId, piece: "settlement" })
		next = updateBonuses(next)
		return Result.ok(next)
	})
}

function handleBuildCity(
	state: GameState,
	playerId: string,
	intersectionId: number,
): Result<GameState, AppError> {
	return withPlayingTurn(state, playerId, "build_city", ({ state, ps }) => {
		const building = state.buildings.find(
			b => b.intersectionId === intersectionId && b.playerId === playerId,
		)
		if (!building || building.kind !== "settlement") {
			return Result.err(
				invalidActionError({
					action: "build_city",
					reason: "No settlement to upgrade",
					phase: state.phase,
				}),
			)
		}
		if (!hasResources(ps.hand, BUILD_COSTS.city)) {
			return Result.err(insufficientResourcesError(BUILD_COSTS.city, ps.hand))
		}
		if (!hasPiece(ps, "city")) {
			return Result.err(insufficientPiecesForPlayer("city", ps))
		}

		let next: GameState = {
			...state,
			buildings: state.buildings.map(b =>
				b.intersectionId === intersectionId && b.playerId === playerId
					? { ...b, kind: "city" as const }
					: b,
			),
			bankStock: creditBank(state.bankStock, BUILD_COSTS.city),
			playerStates: state.playerStates.map(p => {
				if (p.userId !== playerId) return p
				const withCity = consumePiece(p, "city")
				const withReturnedSettlement = returnSettlementPiece(withCity)
				return {
					...withReturnedSettlement,
					hand: subtractResources(withReturnedSettlement.hand, BUILD_COSTS.city),
				}
			}),
		}
		next = appendLog(next, { kind: "built", userId: playerId, piece: "city" })
		return Result.ok(next)
	})
}

function handleBuyDevCard(
	state: GameState,
	playerId: string,
): Result<
	GameState,
	WrongPhaseError | NotYourTurnError | InsufficientResourcesError | InvalidActionError
> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const ps = getPlayerState(state, playerId)
	if (!ps || getCurrentPlayer(state)?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	const blockedDev = robberBlocksTurnActions(state)
	if (blockedDev) {
		return Result.err(
			invalidActionError({ action: "buy_dev_card", reason: blockedDev, phase: state.phase }),
		)
	}
	if (!state.hasRolled) {
		return Result.err(
			invalidActionError({
				action: "buy_dev_card",
				reason: "Must roll first",
				phase: state.phase,
			}),
		)
	}
	if (!hasResources(ps.hand, BUILD_COSTS.devCard)) {
		return Result.err(insufficientResourcesError(BUILD_COSTS.devCard, ps.hand))
	}
	if (state.devDeck.length === 0) {
		return Result.err(
			invalidActionError({ action: "buy_dev_card", reason: "Deck empty", phase: state.phase }),
		)
	}

	const [card, ...rest] = state.devDeck
	const newCard = {
		id: crypto.randomUUID(),
		type: card!,
		playable: false,
	}

	let playerStates = state.playerStates.map(p => {
		if (p.userId !== playerId) return p
		const updated: PlayerState = {
			...p,
			hand: subtractResources(p.hand, BUILD_COSTS.devCard),
			devCards: [...p.devCards, newCard],
		}
		if (card === "victory_point") updated.victoryPointCards += 1
		return updated
	})

	let next: GameState = {
		...state,
		devDeck: rest,
		playerStates,
		bankStock: creditBank(state.bankStock, BUILD_COSTS.devCard),
	}
	next = appendLog(next, { kind: "bought_dev_card", userId: playerId })
	return Result.ok(next)
}

function handleActivateKnight(
	state: GameState,
	playerId: string,
	cardId: string,
): Result<GameState, AppError> {
	return playDevCard(state, playerId, cardId, "knight", s => {
		if (!s.board)
			return Result.err(
				invalidActionError({ action: "activate_knight", reason: "No board", phase: s.phase }),
			)
		let next = appendActivatedDevCard(s, playerId, "knight")
		next = {
			...next,
			pendingRobberMove: true,
			devCardPlayedThisTurn: true,
			playerStates: next.playerStates.map(p =>
				p.userId === playerId ? { ...p, knightsPlayed: p.knightsPlayed + 1 } : p,
			),
		}
		next = updateBonuses(next)
		return Result.ok(next)
	})
}

function handlePlaceRoadBuilding(
	state: GameState,
	playerId: string,
	edgeId: number,
): Result<GameState, AppError> {
	const pending = state.roadBuildingPending
	if (!pending || pending.userId !== playerId) {
		return Result.err(
			invalidActionError({
				action: "place_road_building",
				reason: "No road building in progress",
				phase: state.phase,
			}),
		)
	}

	const built = buildPlayingRoad(state, playerId, edgeId, "place_road_building")
	if (Result.isError(built)) return built

	const buildsRemaining = pending.buildsRemaining - 1
	let next: GameState = {
		...built.value,
		roadBuildingPending: buildsRemaining > 0 ? { userId: playerId, buildsRemaining } : null,
	}
	next = updateBonuses(next)
	return Result.ok(next)
}

function handlePlayRoadBuilding(
	state: GameState,
	playerId: string,
	cardId: string,
	edgeId: number,
): Result<GameState, AppError> {
	if (state.roadBuildingPending) {
		return Result.err(
			invalidActionError({
				action: "play_road_building",
				reason:
					state.roadBuildingPending.userId === playerId
						? "Use place_road_building for the second road"
						: "Another player is building roads",
				phase: state.phase,
			}),
		)
	}

	return playDevCard(state, playerId, cardId, "road_building", s => {
		const ps = getPlayerState(s, playerId)
		if (!ps) {
			return Result.err(notYourTurnError(playerId))
		}
		if (pieceStock(ps, "road") < 2) {
			return Result.err(insufficientPiecesForPlayer("road", ps))
		}

		let next = appendActivatedDevCard(s, playerId, "road_building")

		const built = buildPlayingRoad(next, playerId, edgeId, "play_road_building")
		if (Result.isError(built)) return built
		next = built.value

		next = {
			...next,
			devCardPlayedThisTurn: true,
			roadBuildingPending: { userId: playerId, buildsRemaining: 1 },
		}
		next = updateBonuses(next)
		return Result.ok(next)
	})
}

function handlePlayYearOfPlenty(
	state: GameState,
	playerId: string,
	cardId: string,
	resources: [Resource, Resource],
): Result<GameState, AppError> {
	return playDevCard(state, playerId, cardId, "year_of_plenty", s => {
		for (const r of resources) {
			if ((s.bankStock[r] ?? 0) < 1) {
				return Result.err(
					invalidActionError({
						action: "play_year_of_plenty",
						reason: `Bank has no ${r}`,
						phase: s.phase,
					}),
				)
			}
		}
		let bankStock = s.bankStock
		for (const r of resources) {
			bankStock = debitBank(bankStock, { [r]: 1 })
		}
		const took = toResourceRecord(
			resources.reduce<Partial<Record<Resource, number>>>((acc, r) => {
				acc[r] = (acc[r] ?? 0) + 1
				return acc
			}, {}),
		)
		let next = appendActivatedDevCard(s, playerId, "year_of_plenty")
		next = appendLog(next, {
			kind: "got_resources",
			userId: playerId,
			resources: took,
			source: "year_of_plenty",
		})
		next = {
			...next,
			bankStock,
			devCardPlayedThisTurn: true,
			playerStates: next.playerStates.map(p => {
				if (p.userId !== playerId) return p
				let hand = p.hand
				for (const r of resources) hand = addResources(hand, { [r]: 1 })
				return { ...p, hand }
			}),
		}
		return Result.ok(next)
	})
}

function handlePlayMonopoly(
	state: GameState,
	playerId: string,
	cardId: string,
	resource: Resource,
): Result<GameState, AppError> {
	return playDevCard(state, playerId, cardId, "monopoly", s => {
		let total = 0
		const playerStates = s.playerStates.map(p => {
			if (p.userId === playerId) return p
			total += p.hand[resource]
			return { ...p, hand: { ...p.hand, [resource]: 0 } }
		})
		let next = appendActivatedDevCard(s, playerId, "monopoly")
		if (total > 0) {
			next = appendLog(next, {
				kind: "stole",
				source: "monopoly",
				thiefId: playerId,
				resource,
				amount: total,
			})
		}
		next = {
			...next,
			devCardPlayedThisTurn: true,
			playerStates: playerStates.map(p =>
				p.userId === playerId ? { ...p, hand: addResources(p.hand, { [resource]: total }) } : p,
			),
		}
		return Result.ok(next)
	})
}

function handleMoveRobber(
	state: GameState,
	playerId: string,
	hexId: number,
	stealFrom?: string,
): Result<GameState, WrongPhaseError | NotYourTurnError | InvalidActionError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	if (getCurrentPlayer(state)?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	if (!(state.pendingRobberMove ?? false)) {
		return Result.err(
			invalidActionError({
				action: "move_robber",
				reason: "No robber move pending",
				phase: state.phase,
			}),
		)
	}
	if (state.pendingDiscard.length > 0) {
		return Result.err(
			invalidActionError({
				action: "move_robber",
				reason: "Pending discards",
				phase: state.phase,
			}),
		)
	}
	if (!state.board || hexId === state.board.robberHexId) {
		return Result.err(
			invalidActionError({ action: "move_robber", reason: "Invalid hex", phase: state.phase }),
		)
	}

	let next = finalizeRobberMove(state, playerId, hexId, stealFrom)
	next = { ...next, pendingRobberMove: false }
	return Result.ok(next)
}

function handleDiscard(
	state: GameState,
	playerId: string,
	cards: Record<Resource, number>,
): Result<GameState, WrongPhaseError | InvalidActionError | InsufficientResourcesError> {
	if (!state.pendingDiscard.includes(playerId)) {
		return Result.err(
			invalidActionError({ action: "discard", reason: "Not required", phase: state.phase }),
		)
	}
	const ps = getPlayerState(state, playerId)
	if (!ps)
		return Result.err(
			invalidActionError({ action: "discard", reason: "Player not found", phase: state.phase }),
		)

	const total = Object.values(cards).reduce((a, b) => a + b, 0)
	const handTotal = Object.values(ps.hand).reduce((a, b) => a + b, 0)
	const required = Math.floor(handTotal / 2)
	if (total !== required) {
		return Result.err(
			invalidActionError({
				action: "discard",
				reason: `Must discard ${required}`,
				phase: state.phase,
			}),
		)
	}
	if (!hasResources(ps.hand, cards)) {
		return Result.err(insufficientResourcesError(cards, ps.hand))
	}

	const playerStates = state.playerStates.map(p =>
		p.userId === playerId ? { ...p, hand: subtractResources(p.hand, cards) } : p,
	)
	const pendingDiscard = state.pendingDiscard.filter(id => id !== playerId)
	let next = appendLog(
		{
			...state,
			playerStates,
			pendingDiscard,
			bankStock: creditBank(state.bankStock, cards),
		},
		{ kind: "discarded", userId: playerId, resources: toResourceRecord(cards) },
	)
	return Result.ok(next)
}

function newTradeOffer(
	partial: Omit<
		TradeOffer,
		"id" | "createdAt" | "expiresAt" | "declinedBy" | "acceptedBy" | "acceptorGiveByPlayerId"
	>,
): TradeOffer {
	const now = Date.now()
	return {
		...partial,
		id: crypto.randomUUID(),
		createdAt: now,
		expiresAt: now + TRADE_OFFER_TIMEOUT_MS,
		declinedBy: [],
		acceptedBy: [],
		acceptorGiveByPlayerId: {},
		offerAny: partial.offerAny ?? false,
		requestAny: partial.requestAny ?? false,
	}
}

function validatePlayerTradeSides(
	offer: Record<Resource, number>,
	request: Record<Resource, number>,
	offerAny?: boolean,
	requestAny?: boolean,
): string | null {
	const oa = offerAny ?? false
	const ra = requestAny ?? false
	if (!oa && sumHand(offer) <= 0) return "Offer must include resources"
	if (!ra && sumHand(request) <= 0) return "Request must include resources"
	return null
}

function handleBankTrade(
	state: GameState,
	playerId: string,
	give: Record<Resource, number>,
	receive: Record<Resource, number>,
): Result<GameState, AppError> {
	return withPlayingTurn(state, playerId, "bank_trade", ({ state, ps }) => {
		if (!state.hasRolled) {
			return Result.err(
				invalidActionError({
					action: "bank_trade",
					reason: "Must roll first",
					phase: state.phase,
				}),
			)
		}
		if (!hasResources(ps.hand, give)) {
			return Result.err(insufficientResourcesError(give, ps.hand))
		}
		const validation = validateBankTrade(state, playerId, give, receive)
		if (!validation.ok) {
			return Result.err(
				invalidActionError({
					action: "bank_trade",
					reason: validation.reason,
					phase: state.phase,
				}),
			)
		}

		const bankStock = { ...state.bankStock }
		for (const r of RESOURCES) {
			const out = receive[r] ?? 0
			const in_ = give[r] ?? 0
			if (out > 0) bankStock[r] -= out
			if (in_ > 0) bankStock[r] += in_
		}

		const playerStates = state.playerStates.map(p => {
			if (p.userId !== playerId) return p
			let hand = subtractResources(p.hand, give)
			hand = addResources(hand, receive)
			return { ...p, hand }
		})

		let next: GameState = { ...state, playerStates, bankStock }
		next = appendLog(next, {
			kind: "bank_traded",
			userId: playerId,
			gave: toResourceRecord(give),
			took: toResourceRecord(receive),
		})
		return Result.ok(next)
	})
}

function handleOfferTrade(
	state: GameState,
	playerId: string,
	offer: Record<Resource, number>,
	request: Record<Resource, number>,
	offerAny?: boolean,
	requestAny?: boolean,
	targetId?: string,
): Result<GameState, AppError> {
	return withPlayingTurn(state, playerId, "offer_trade", ({ state, ps }) => {
		if (!state.hasRolled) {
			return Result.err(
				invalidActionError({
					action: "offer_trade",
					reason: "Must roll first",
					phase: state.phase,
				}),
			)
		}
		const sideErr = validatePlayerTradeSides(offer, request, offerAny, requestAny)
		if (sideErr) {
			return Result.err(
				invalidActionError({
					action: "offer_trade",
					reason: sideErr,
					phase: state.phase,
				}),
			)
		}
		if (!(offerAny ?? false) && !hasResources(ps.hand, offer)) {
			return Result.err(insufficientResourcesError(offer, ps.hand))
		}

		const tradeOffer = newTradeOffer({
			fromId: playerId,
			toId: targetId ?? null,
			offer,
			request,
			offerAny: offerAny ?? false,
			requestAny: requestAny ?? false,
		})

		const withoutMine = state.activeTradeOffers.filter(o => o.fromId !== playerId)
		let next: GameState = {
			...state,
			activeTradeOffers: [...withoutMine, tradeOffer],
		}
		next = appendLog(next, {
			kind: "offered_trade",
			userId: playerId,
			offer: toResourceRecord(offer),
			request: toResourceRecord(request),
			offerAny: offerAny || undefined,
			requestAny: requestAny || undefined,
		})
		return Result.ok(next)
	})
}

function handleCounterTrade(
	state: GameState,
	playerId: string,
	parentOfferId: string,
	offer: Record<Resource, number>,
	request: Record<Resource, number>,
	offerAny?: boolean,
	requestAny?: boolean,
): Result<GameState, AppError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const current = getCurrentPlayer(state)
	if (current?.userId === playerId) {
		return Result.err(
			invalidActionError({
				action: "counter_trade",
				reason: "Use offer_trade on your turn",
				phase: state.phase,
			}),
		)
	}
	const parent = state.activeTradeOffers.find(o => o.id === parentOfferId)
	if (!parent || parent.fromId !== current?.userId) {
		return Result.err(
			invalidActionError({
				action: "counter_trade",
				reason: "Invalid parent offer",
				phase: state.phase,
			}),
		)
	}
	if (!isEligibleTradeResponder(state, parent, playerId)) {
		return Result.err(
			invalidActionError({
				action: "counter_trade",
				reason: "Cannot counter this offer",
				phase: state.phase,
			}),
		)
	}

	const ps = getPlayerState(state, playerId)
	if (!ps) {
		return Result.err(notYourTurnError(playerId))
	}
	const sideErr = validatePlayerTradeSides(offer, request, offerAny, requestAny)
	if (sideErr) {
		return Result.err(
			invalidActionError({
				action: "counter_trade",
				reason: sideErr,
				phase: state.phase,
			}),
		)
	}
	if (!(offerAny ?? false) && !hasResources(ps.hand, offer)) {
		return Result.err(insufficientResourcesError(offer, ps.hand))
	}

	const tradeOffer = newTradeOffer({
		fromId: playerId,
		toId: parent.fromId,
		offer,
		request,
		offerAny: offerAny ?? false,
		requestAny: requestAny ?? false,
		parentOfferId,
	})

	let next: GameState = {
		...state,
		activeTradeOffers: [...state.activeTradeOffers, tradeOffer],
	}
	next = appendLog(next, {
		kind: "offered_trade",
		userId: playerId,
		offer: toResourceRecord(offer),
		request: toResourceRecord(request),
		offerAny: offerAny || undefined,
		requestAny: requestAny || undefined,
	})
	return Result.ok(next)
}

function validateTradeAcceptance(
	state: GameState,
	offer: TradeOffer,
	acceptorId: string,
	acceptorGive?: Record<Resource, number>,
): Result<{ acceptorGive: Partial<ResourceHand> }, AppError> {
	const acceptor = getPlayerState(state, acceptorId)
	const offerer = getPlayerState(state, offer.fromId)
	if (!acceptor || !offerer) {
		return Result.err(
			invalidActionError({
				action: "accept_trade",
				reason: "Player not found",
				phase: state.phase,
			}),
		)
	}

	if (offer.offerAny) {
		if (!acceptorGive || sumHand(acceptorGive) <= 0) {
			return Result.err(
				invalidActionError({
					action: "accept_trade",
					reason: "Must specify resources to give",
					phase: state.phase,
				}),
			)
		}
		if (!hasResources(acceptor.hand, acceptorGive)) {
			return Result.err(insufficientResourcesError(acceptorGive, acceptor.hand))
		}
	} else if (!hasResources(offerer.hand, offer.offer)) {
		return Result.err(insufficientResourcesError(offer.offer, offerer.hand))
	}

	const acceptorPays = offer.offerAny ? acceptorGive! : offer.request
	if (!hasResources(acceptor.hand, acceptorPays)) {
		return Result.err(insufficientResourcesError(acceptorPays, acceptor.hand))
	}

	return Result.ok({ acceptorGive: acceptorPays })
}

function executeTradeWithAcceptor(
	state: GameState,
	offer: TradeOffer,
	acceptorId: string,
	acceptorGive: Partial<ResourceHand>,
): Result<GameState, AppError> {
	const offerer = getPlayerState(state, offer.fromId)
	const acceptor = getPlayerState(state, acceptorId)
	if (!offerer || !acceptor) {
		return Result.err(
			invalidActionError({
				action: "confirm_trade",
				reason: "Player not found",
				phase: state.phase,
			}),
		)
	}

	if (offer.offerAny) {
		if (!hasResources(acceptor.hand, acceptorGive)) {
			return Result.err(insufficientResourcesError(acceptorGive, acceptor.hand))
		}
	} else if (!hasResources(offerer.hand, offer.offer)) {
		return Result.err(insufficientResourcesError(offer.offer, offerer.hand))
	}

	const acceptorPays = offer.offerAny ? acceptorGive : offer.request
	if (!hasResources(acceptor.hand, acceptorPays)) {
		return Result.err(insufficientResourcesError(acceptorPays, acceptor.hand))
	}

	const offererPays = offer.offerAny ? offer.request : offer.offer
	const offererGets = offer.offerAny ? acceptorGive : offer.request
	const acceptorGets = offer.offer

	const playerStates = state.playerStates.map(p => {
		if (p.userId === offer.fromId) {
			let hand = subtractResources(p.hand, offererPays)
			hand = addResources(hand, offererGets)
			return { ...p, hand }
		}
		if (p.userId === acceptorId) {
			let hand = subtractResources(p.hand, acceptorPays)
			hand = addResources(hand, acceptorGets)
			return { ...p, hand }
		}
		return p
	})

	const removedIds = new Set([offer.id])
	for (const o of state.activeTradeOffers) {
		if (o.parentOfferId === offer.id) removedIds.add(o.id)
	}

	let next: GameState = {
		...state,
		playerStates,
		activeTradeOffers: state.activeTradeOffers.filter(o => !removedIds.has(o.id)),
	}
	next = appendLog(next, {
		kind: "accepted_trade",
		fromUserId: offer.fromId,
		toUserId: acceptorId,
		gave: toResourceRecord(offererPays),
		took: toResourceRecord(acceptorPays),
		offerAny: offer.offerAny || undefined,
		requestAny: offer.requestAny || undefined,
	})
	return Result.ok(next)
}

function handleAcceptTrade(
	state: GameState,
	playerId: string,
	offerId: string,
	acceptorGive?: Record<Resource, number>,
): Result<GameState, AppError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const offer = state.activeTradeOffers.find(o => o.id === offerId)
	if (!offer) {
		return Result.err(
			invalidActionError({
				action: "accept_trade",
				reason: "Offer not found",
				phase: state.phase,
			}),
		)
	}
	if (!isEligibleTradeResponder(state, offer, playerId)) {
		return Result.err(
			invalidActionError({
				action: "accept_trade",
				reason: "Cannot accept this offer",
				phase: state.phase,
			}),
		)
	}

	const validated = validateTradeAcceptance(state, offer, playerId, acceptorGive)
	if (Result.isError(validated)) return Result.err(validated.error)

	const resolvedGive = validated.value.acceptorGive
	const acceptedBy = offer.acceptedBy.includes(playerId)
		? offer.acceptedBy
		: [...offer.acceptedBy, playerId]
	const acceptorGiveByPlayerId: TradeOffer["acceptorGiveByPlayerId"] = {
		...offer.acceptorGiveByPlayerId,
		[playerId]: resolvedGive,
	}

	return Result.ok({
		...state,
		activeTradeOffers: state.activeTradeOffers.map(o =>
			o.id === offerId ? { ...o, acceptedBy, acceptorGiveByPlayerId } : o,
		),
	})
}

function handleConfirmTrade(
	state: GameState,
	playerId: string,
	offerId: string,
	withPlayerId: string,
): Result<GameState, AppError> {
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	const offer = state.activeTradeOffers.find(o => o.id === offerId)
	if (!offer) {
		return Result.err(
			invalidActionError({
				action: "confirm_trade",
				reason: "Offer not found",
				phase: state.phase,
			}),
		)
	}
	if (!canConfirmTrade(offer, playerId)) {
		return Result.err(
			invalidActionError({
				action: "confirm_trade",
				reason: "Cannot confirm this offer",
				phase: state.phase,
			}),
		)
	}
	if (!offer.acceptedBy.includes(withPlayerId)) {
		return Result.err(
			invalidActionError({
				action: "confirm_trade",
				reason: "Player has not accepted",
				phase: state.phase,
			}),
		)
	}

	const acceptorGive = offer.acceptorGiveByPlayerId[withPlayerId]
	if (!acceptorGive) {
		return Result.err(
			invalidActionError({
				action: "confirm_trade",
				reason: "Missing acceptor resources",
				phase: state.phase,
			}),
		)
	}

	return executeTradeWithAcceptor(state, offer, withPlayerId, acceptorGive)
}

function handleRejectTrade(
	state: GameState,
	playerId: string,
	offerId: string,
): Result<GameState, InvalidActionError> {
	const offer = state.activeTradeOffers.find(o => o.id === offerId)
	if (!offer) {
		return Result.err(
			invalidActionError({
				action: "reject_trade",
				reason: "Offer not found",
				phase: state.phase,
			}),
		)
	}
	if (!isEligibleTradeResponder(state, offer, playerId)) {
		return Result.err(
			invalidActionError({
				action: "reject_trade",
				reason: "Cannot reject this offer",
				phase: state.phase,
			}),
		)
	}
	const declinedBy = offer.declinedBy.includes(playerId)
		? offer.declinedBy
		: [...offer.declinedBy, playerId]
	const acceptedBy = offer.acceptedBy.filter(id => id !== playerId)
	const { [playerId]: _removed, ...acceptorGiveByPlayerId } = offer.acceptorGiveByPlayerId
	let next: GameState = {
		...state,
		activeTradeOffers: state.activeTradeOffers.map(o =>
			o.id === offerId ? { ...o, declinedBy, acceptedBy, acceptorGiveByPlayerId } : o,
		),
	}
	next = removeFullyDeclinedOffers(next)
	return Result.ok(next)
}

function handleCancelTrade(
	state: GameState,
	playerId: string,
	offerId: string,
): Result<GameState, InvalidActionError> {
	const offer = state.activeTradeOffers.find(o => o.id === offerId)
	if (!offer || offer.fromId !== playerId) {
		return Result.err(
			invalidActionError({
				action: "cancel_trade",
				reason: "Not your offer",
				phase: state.phase,
			}),
		)
	}
	const removedIds = new Set([offerId])
	for (const o of state.activeTradeOffers) {
		if (o.parentOfferId === offerId) removedIds.add(o.id)
	}
	return Result.ok({
		...state,
		activeTradeOffers: state.activeTradeOffers.filter(o => !removedIds.has(o.id)),
	})
}

function playDevCard(
	state: GameState,
	playerId: string,
	cardId: string,
	expectedType: DevCardType,
	play: (state: GameState) => Result<GameState, AppError>,
): Result<GameState, AppError> {
	const action =
		expectedType === "knight" ? ("activate_knight" as const) : (`play_${expectedType}` as const)
	if (state.phase !== "playing") {
		return Result.err(wrongPhaseError("playing", state.phase))
	}
	if (getCurrentPlayer(state)?.userId !== playerId) {
		return Result.err(notYourTurnError(playerId))
	}
	if (state.pendingDiscard.length > 0) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Pending discards",
				phase: state.phase,
			}),
		)
	}
	if ((state.pendingRobberMove ?? false) && expectedType !== "knight") {
		return Result.err(
			invalidActionError({
				action,
				reason: "Must move robber",
				phase: state.phase,
			}),
		)
	}
	if (state.roadBuildingPending?.userId === playerId) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Must finish Road Building",
				phase: state.phase,
			}),
		)
	}
	if (state.devCardPlayedThisTurn) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Already played dev card",
				phase: state.phase,
			}),
		)
	}
	if (!state.hasRolled && expectedType !== "knight") {
		return Result.err(
			invalidActionError({
				action,
				reason: "Must roll first",
				phase: state.phase,
			}),
		)
	}
	const ps = getPlayerState(state, playerId)
	const cardIdx = ps?.devCards.findIndex(c => c.id === cardId && c.playable) ?? -1
	if (cardIdx < 0) {
		return Result.err(
			invalidActionError({
				action,
				reason: "No playable card",
				phase: state.phase,
			}),
		)
	}
	const card = ps!.devCards[cardIdx]!
	if (card.type !== expectedType) {
		return Result.err(
			invalidActionError({
				action,
				reason: "Card type mismatch",
				phase: state.phase,
			}),
		)
	}

	const result = play(state)
	if (Result.isError(result)) return result

	return Result.ok({
		...result.value,
		playerStates: result.value.playerStates.map(p => {
			if (p.userId !== playerId) return p
			const devCards = [...p.devCards]
			devCards.splice(cardIdx, 1)
			return { ...p, devCards }
		}),
	})
}

function robberBlocksTurnActions(state: GameState): string | null {
	if (state.pendingDiscard.length > 0) return "Pending discards"
	if (state.pendingRobberMove ?? false) return "Must move robber"
	return null
}

function moveRobber(state: GameState, hexId: number): GameState {
	if (!state.board) return state
	return {
		...state,
		board: { ...state.board, robberHexId: hexId },
	}
}

function stealFromPlayer(
	state: GameState,
	thiefId: string,
	victimId?: string,
): { state: GameState; stolen?: Resource } {
	if (!victimId || victimId === thiefId) return { state }
	const victim = getPlayerState(state, victimId)
	if (!victim) return { state }

	const cards: Resource[] = []
	for (const r of RESOURCES) {
		for (let i = 0; i < victim.hand[r]; i++) cards.push(r)
	}
	if (cards.length === 0) return { state }

	const stolen = cards[Math.floor(Math.random() * cards.length)]!
	return {
		stolen,
		state: {
			...state,
			playerStates: state.playerStates.map(p => {
				if (p.userId === victimId) return { ...p, hand: subtractResources(p.hand, { [stolen]: 1 }) }
				if (p.userId === thiefId) return { ...p, hand: addResources(p.hand, { [stolen]: 1 }) }
				return p
			}),
		},
	}
}

function finalizeRobberMove(
	state: GameState,
	thiefId: string,
	hexId: number,
	stealFrom?: string,
): GameState {
	let next = moveRobber(state, hexId)
	const { state: afterSteal, stolen } = stealFromPlayer(next, thiefId, stealFrom)
	next = appendLog(afterSteal, { kind: "moved_robber", userId: thiefId, hexId })
	if (stealFrom && stolen) {
		next = appendLog(next, {
			kind: "stole",
			source: "robber",
			thiefId,
			victimId: stealFrom,
			resource: stolen,
		})
	}
	return next
}

function playerMeetsVictoryThreshold(state: GameState, userId: string): boolean {
	const vpTarget = state.settings.victoryPoints ?? DEFAULT_VP_TO_WIN
	return computeTotalVP(state, userId) >= vpTarget
}

function canCompleteTurn(state: GameState, playerId: string): boolean {
	const current = getCurrentPlayer(state)
	if (!current || current.userId !== playerId) return false
	if (!state.hasRolled) return false
	if (state.pendingDiscard.length > 0) return false
	if (state.pendingRobberMove ?? false) return false
	if (state.roadBuildingPending?.userId === playerId) return false
	return true
}

function advanceTurnAfterPlayerEnd(state: GameState, playerId: string): GameState {
	const nextIndex = (state.currentPlayerIndex + 1) % state.playerStates.length
	let next: GameState = removeOffersForPlayer(state, playerId)
	next = {
		...next,
		currentPlayerIndex: nextIndex,
		hasRolled: false,
		hasBuiltThisTurn: false,
		devCardPlayedThisTurn: false,
		lastDice: null,
		pendingRobberMove: false,
		roadBuildingPending: null,
		playerStates: next.playerStates.map(p => ({
			...p,
			devCards: p.devCards.map(c => ({
				...c,
				playedThisTurn: false,
				playable: c.playable || c.type !== "victory_point",
			})),
		})),
	}

	next = appendTurnSeparator(next)
	next = updateBonuses(next)
	next = checkWinner(next, playerId)
	if (next.phase === "playing") {
		next = withRollTimer(next)
	} else {
		next = clearTurnTimers(next)
	}
	return next
}

/** End the active player's turn when they reach the VP target mid-turn. */
function tryAutoEndTurnForVictory(state: GameState): GameState {
	if (state.phase !== "playing") return state
	const current = getCurrentPlayer(state)
	if (!current || !playerMeetsVictoryThreshold(state, current.userId)) return state
	if (!canCompleteTurn(state, current.userId)) return state
	return advanceTurnAfterPlayerEnd(state, current.userId)
}

function updateBonuses(state: GameState): GameState {
	let longestRoadPlayerId = state.longestRoadPlayerId
	let largestArmyPlayerId = state.largestArmyPlayerId

	let maxRoad = 0
	for (const p of state.playerStates) {
		const len = computeRoadLength(state, p.userId)
		if (len >= LONGEST_ROAD_MIN && len > maxRoad) {
			maxRoad = len
			longestRoadPlayerId = p.userId
		}
	}

	let maxKnights = 0
	for (const p of state.playerStates) {
		if (p.knightsPlayed >= LARGEST_ARMY_MIN && p.knightsPlayed > maxKnights) {
			maxKnights = p.knightsPlayed
			largestArmyPlayerId = p.userId
		}
	}

	return { ...state, longestRoadPlayerId, largestArmyPlayerId }
}

/** Only the player who just ended their turn can win; VP is not earned on others' turns. */
function checkWinner(state: GameState, endedPlayerId: string): GameState {
	if (!playerMeetsVictoryThreshold(state, endedPlayerId)) return state
	return clearTurnTimers({ ...state, phase: "finished", winnerId: endedPlayerId })
}

function shuffle<T>(arr: T[], seed: number): T[] {
	const rng = () => {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff
		return seed / 0x7fffffff
	}
	const copy = [...arr]
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1))
		;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
	}
	return copy
}

export { createInitialGameState, PLAYER_COLORS }
