import type { GameState } from "@/game/state/types"
import { describe, expect, it } from "bun:test"
import { Result } from "better-result"
import { generateBoard } from "@/game/board/generate"
import { roomSettingsSchema } from "@/game/protocol/messages"
import { applyDiceProduction } from "@/game/rules/bank-production"
import { getPlayerPortAccess, getResourceBankRate } from "@/game/rules/trade"
import { initialBankStock } from "@/game/rules/trade"
import {
	getPlayersOnHex,
	intersectionsForHex,
	listBuildableRoadEdges,
} from "@/game/rules/validators"
import { productionForHex } from "@/game/rules/validators"
import { applyAction } from "@/game/state/apply-action"
import { redactActionLogForViewer } from "@/game/state/game-log"
import { setupOrder } from "@/game/state/setup-actions"
import {
	createInitialGameStateForTest,
	getCurrentPlayer,
	getPlayerState,
	initPlayerStates,
	toPublicState,
} from "@/game/state/types"
import {
	INTERSECTION_COUNT,
	INTERSECTION_EDGES,
	INTERSECTION_HEXES,
	WATER_TIP_INTERSECTIONS,
} from "@/game/topology/hexes"
import {
	addResources,
	BUILD_COSTS,
	DEV_CARDS_IN_BANK,
	emptyHand,
	PLAYER_PRODUCTION_LIMITS,
} from "@/game/types"

describe("applyAction lobby kick", () => {
	const base = createInitialGameStateForTest(
		"room1",
		"Test Room",
		"host",
		"Host",
		roomSettingsSchema.parse({}),
	)
	const withGuest = {
		...base,
		players: [
			...base.players,
			{ userId: "p2", displayName: "Player 2", isHost: false, ready: false, color: "#3498db" },
		],
	}

	it("removes the player and records a lobby ban", () => {
		const result = applyAction(withGuest, { type: "kick_player", playerId: "p2" }, "host")
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) throw new Error("expected ok")
		expect(result.value.players.map(p => p.userId)).toEqual(["host"])
		expect(result.value.bannedUserIds).toContain("p2")
	})

	it("rejects kick from non-host", () => {
		const result = applyAction(withGuest, { type: "kick_player", playerId: "host" }, "p2")
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("NotHostError")
	})
})

describe("applyAction lobby", () => {
	const base = createInitialGameStateForTest(
		"room1",
		"Test Room",
		"host",
		"Host",
		roomSettingsSchema.parse({}),
	)

	it("requires min 2 players to start", () => {
		const ready = {
			...base,
			players: base.players.map(p => ({ ...p, ready: true })),
		}
		const result = applyAction(ready, { type: "start_game" }, "host")
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("MinPlayersError")
	})

	it("starts with 2 ready players", () => {
		const twoPlayers = {
			...base,
			players: [
				...base.players.map(p => ({ ...p, ready: true })),
				{ userId: "p2", displayName: "Player 2", isHost: false, ready: true, color: "#3498db" },
			],
		}
		const result = applyAction(twoPlayers, { type: "start_game" }, "host")
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) throw new Error("expected ok")
		expect(result.value.phase).toBe("setup")
		expect(result.value.board).not.toBeNull()
		expect(result.value.setupPendingIntersection).toBeNull()
	})
})

function twoPlayerGame(): GameState {
	const base = createInitialGameStateForTest(
		"room1",
		"Test",
		"p1",
		"P1",
		roomSettingsSchema.parse({}),
	)
	const withP2 = {
		...base,
		players: [
			...base.players.map(p => ({ ...p, ready: true })),
			{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
		],
	}
	const started = applyAction(withP2, { type: "start_game" }, "p1")
	if (!Result.isOk(started)) throw started.error
	return started.value
}

function threePlayerGame(): GameState {
	const base = createInitialGameStateForTest(
		"room1",
		"Test",
		"p1",
		"P1",
		roomSettingsSchema.parse({}),
	)
	const withPlayers = {
		...base,
		players: [
			...base.players.map(p => ({ ...p, ready: true })),
			{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
			{ userId: "p3", displayName: "P3", isHost: false, ready: true, color: "#2ecc71" },
		],
	}
	const started = applyAction(withPlayers, { type: "start_game" }, "p1")
	if (!Result.isOk(started)) throw started.error
	return started.value
}

function currentPlayerId(state: GameState): string {
	const idx = setupOrder(state)[state.setupStep]
	return state.playerStates[idx!]!.userId
}

function finishSettlementAndRoad(state: GameState): GameState {
	let s = state
	if (s.setupPendingIntersection !== null) {
		const edges = INTERSECTION_EDGES[s.setupPendingIntersection] ?? []
		for (const edgeId of edges) {
			const res = tryPlaceRoad(s, edgeId)
			if (Result.isOk(res)) return res.value
		}
		throw new Error("could not build road")
	}
	for (let i = 0; i < INTERSECTION_COUNT; i++) {
		const res = tryPlaceSettlement(s, i)
		if (Result.isOk(res)) {
			s = res.value
			break
		}
	}
	const edges = INTERSECTION_EDGES[s.setupPendingIntersection!] ?? []
	for (const edgeId of edges) {
		const res = tryPlaceRoad(s, edgeId)
		if (Result.isOk(res)) return res.value
	}
	throw new Error("could not finish placement")
}

function tryPlaceSettlement(state: GameState, intersectionId: number) {
	const pid = currentPlayerId(state)
	return applyAction(state, { type: "setup_build_settlement", intersectionId }, pid)
}

function tryPlaceRoad(state: GameState, edgeId: number) {
	const pid = currentPlayerId(state)
	return applyAction(state, { type: "setup_build_road", edgeId }, pid)
}

function completeSetup(state: GameState): GameState {
	let s = state
	const maxSteps = state.players.length * 4
	for (let step = 0; step < maxSteps && s.phase === "setup"; step++) {
		if (s.setupPendingIntersection !== null) {
			const edges = INTERSECTION_EDGES[s.setupPendingIntersection] ?? []
			let placed = false
			for (const edgeId of edges) {
				const res = tryPlaceRoad(s, edgeId)
				if (Result.isOk(res)) {
					s = res.value
					placed = true
					break
				}
			}
			if (!placed) throw new Error("could not build road")
			continue
		}
		let placed = false
		for (let i = 0; i < INTERSECTION_COUNT; i++) {
			const res = tryPlaceSettlement(s, i)
			if (Result.isOk(res)) {
				s = res.value
				placed = true
				break
			}
		}
		if (!placed) throw new Error("could not build settlement at step " + step)
	}
	return s
}

describe("setup placement", () => {
	it("allows setup settlement on water-tip intersections", () => {
		let state = twoPlayerGame()
		const intersectionId = WATER_TIP_INTERSECTIONS[0]!
		const result = tryPlaceSettlement(state, intersectionId)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.buildings).toContainEqual({
			intersectionId,
			playerId: currentPlayerId(state),
			kind: "settlement",
		})
	})

	it("allows setup road on each edge of a coastal intersection", () => {
		const intersectionId = INTERSECTION_HEXES.findIndex(hexes => hexes.length === 2)
		expect(intersectionId).toBeGreaterThanOrEqual(0)
		expect(INTERSECTION_EDGES[intersectionId]).toHaveLength(3)

		for (const edgeId of INTERSECTION_EDGES[intersectionId]!) {
			let state = twoPlayerGame()
			const settlement = tryPlaceSettlement(state, intersectionId)
			expect(Result.isOk(settlement)).toBe(true)
			if (!Result.isOk(settlement)) continue
			state = settlement.value

			const road = tryPlaceRoad(state, edgeId)
			expect(Result.isOk(road)).toBe(true)
			if (!Result.isOk(road)) continue
			expect(road.value.roads).toEqual([{ edgeId, playerId: currentPlayerId(state) }])
		}
	})

	it("allows setup road on each edge of a 3-hex interior intersection", () => {
		const intersectionId = INTERSECTION_HEXES.findIndex(hexes => hexes.length === 3)
		expect(intersectionId).toBeGreaterThanOrEqual(0)
		expect(INTERSECTION_EDGES[intersectionId]).toHaveLength(3)

		for (const edgeId of INTERSECTION_EDGES[intersectionId]!) {
			let state = twoPlayerGame()
			const settlement = tryPlaceSettlement(state, intersectionId)
			expect(Result.isOk(settlement)).toBe(true)
			if (!Result.isOk(settlement)) continue
			state = settlement.value

			const road = tryPlaceRoad(state, edgeId)
			expect(Result.isOk(road)).toBe(true)
			if (!Result.isOk(road)) continue
			expect(road.value.roads).toEqual([{ edgeId, playerId: currentPlayerId(state) }])
		}
	})

	it("places settlement and road in separate steps", () => {
		let state = twoPlayerGame()
		const res = tryPlaceSettlement(state, 0)
		expect(Result.isOk(res)).toBe(true)
		if (!Result.isOk(res)) return
		state = res.value
		expect(state.buildings).toHaveLength(1)
		expect(state.roads).toHaveLength(0)
		expect(state.setupPendingIntersection).toBe(0)

		const edge = INTERSECTION_EDGES[0]![0]!
		const roadRes = tryPlaceRoad(state, edge)
		expect(Result.isOk(roadRes)).toBe(true)
		if (!Result.isOk(roadRes)) return
		expect(roadRes.value.roads).toHaveLength(1)
		expect(roadRes.value.setupPendingIntersection).toBeNull()
		expect(roadRes.value.setupStep).toBe(1)
	})

	it("completes full setup into playing phase", () => {
		const state = completeSetup(twoPlayerGame())
		expect(state.phase).toBe("playing")
		expect(state.buildings.length).toBe(4)
		expect(state.roads.length).toBe(4)
	})

	it("randomizes setup turn order at game start", () => {
		const state = twoPlayerGame()
		expect(state.setupTurnOrder).toHaveLength(2)
		expect(new Set(state.setupTurnOrder).size).toBe(2)
	})

	it("round 2 starts with the last player from round 1", () => {
		let state = twoPlayerGame()
		const order = state.setupTurnOrder
		const lastInRound1 = order[order.length - 1]!

		state = finishSettlementAndRoad(state)
		expect(state.setupStep).toBe(1)

		state = finishSettlementAndRoad(state)
		expect(state.setupRound).toBe(2)
		expect(state.setupStep).toBe(0)
		expect(state.currentPlayerIndex).toBe(lastInRound1)
		expect(state.playerStates[state.currentPlayerIndex]?.userId).toBe(currentPlayerId(state))
	})

	it("first player in round 1 starts the main game", () => {
		const state = completeSetup(twoPlayerGame())
		expect(state.currentPlayerIndex).toBe(state.setupTurnOrder[0]!)
	})

	it("grants starting resources to each player after their round 2 settlement", () => {
		let state = twoPlayerGame()
		const hexes = state.board!.hexes

		function handTotal(userId: string) {
			const hand = state.playerStates.find(p => p.userId === userId)!.hand
			return Object.values(hand).reduce((a, b) => a + b, 0)
		}

		function expectedResourcesAt(intersectionId: number) {
			const touching = INTERSECTION_HEXES[intersectionId] ?? []
			let count = 0
			for (const hexId of touching) {
				const terrain = hexes[hexId]?.terrain
				if (!terrain || terrain === "desert") continue
				if (productionForHex(terrain)) count++
			}
			return count
		}

		function placeRound2SettlementWithResources(playerId: string) {
			for (let i = 0; i < INTERSECTION_COUNT; i++) {
				if (expectedResourcesAt(i) === 0) continue
				const settlement = tryPlaceSettlement(state, i)
				if (!Result.isOk(settlement)) continue
				state = settlement.value
				expect(handTotal(playerId)).toBe(expectedResourcesAt(i))
				const edges = INTERSECTION_EDGES[i] ?? []
				for (const edgeId of edges) {
					const road = tryPlaceRoad(state, edgeId)
					if (Result.isOk(road)) {
						state = road.value
						return i
					}
				}
				throw new Error("could not build road after settlement")
			}
			throw new Error("could not find resource-producing intersection")
		}

		// Round 1: both players place without receiving starting resources.
		state = finishSettlementAndRoad(state)
		state = finishSettlementAndRoad(state)
		expect(state.setupRound).toBe(2)
		expect(handTotal("p1")).toBe(0)
		expect(handTotal("p2")).toBe(0)

		const firstPlayer = currentPlayerId(state)
		placeRound2SettlementWithResources(firstPlayer)

		const otherPlayer = state.players.find(p => p.userId !== firstPlayer)!.userId
		expect(handTotal(otherPlayer)).toBe(0)

		placeRound2SettlementWithResources(otherPlayer)
		for (const player of state.players) {
			const buildings = state.buildings.filter(b => b.playerId === player.userId)
			const round2Settlement = buildings[buildings.length - 1]!
			expect(handTotal(player.userId)).toBe(expectedResourcesAt(round2Settlement.intersectionId))
		}
	})
})

describe("dice production", () => {
	it("only grants resources to players with buildings on matching hexes", () => {
		const board = generateBoard(42)
		if (!Result.isOk(board)) throw board.error

		const state: GameState = {
			...twoPlayerGame(),
			phase: "playing",
			setupRound: null,
			setupStep: 0,
			setupPendingIntersection: null,
			board: board.value,
			buildings: [{ intersectionId: 10, playerId: "p1", kind: "settlement" }],
			roads: [],
			playerStates: initPlayerStates({
				...twoPlayerGame(),
				players: [
					{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
					{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
				],
			}),
			currentPlayerIndex: 0,
			hasRolled: false,
		}

		const hexes = state.board!.hexes
		let targetTotal: number | null = null
		for (let hexId = 0; hexId < hexes.length; hexId++) {
			const producers = getPlayersOnHex(state, hexId)
			if (producers.some(g => g.playerId === "p1") && !producers.some(g => g.playerId === "p2")) {
				targetTotal = hexes[hexId]!.number
				break
			}
		}
		expect(targetTotal).not.toBeNull()

		let rolled: GameState | null = null
		for (let i = 0; i < 500; i++) {
			const res = applyAction(
				{ ...state, hasRolled: false, lastDice: null },
				{ type: "roll_dice" },
				"p1",
			)
			if (!Result.isOk(res)) continue
			const total = res.value.lastDice![0] + res.value.lastDice![1]
			if (total === 7 || total !== targetTotal) continue
			rolled = res.value
			break
		}
		expect(rolled).not.toBeNull()

		const p1 = rolled!.playerStates.find(p => p.userId === "p1")!
		const p2 = rolled!.playerStates.find(p => p.userId === "p2")!
		expect(Object.values(p1.hand).reduce((a, b) => a + b, 0)).toBeGreaterThan(0)
		expect(Object.values(p2.hand).reduce((a, b) => a + b, 0)).toBe(0)

		const granted = Object.values(p1.hand).reduce((a, b) => a + b, 0)
		const startStock = initialBankStock()
		for (const r of ["lumber", "brick", "wool", "grain", "ore"] as const) {
			expect(rolled!.bankStock[r]).toBeLessThanOrEqual(startStock[r])
		}
		const totalBankAfter = Object.values(rolled!.bankStock).reduce((a, b) => a + b, 0)
		const totalBankBefore = Object.values(startStock).reduce((a, b) => a + b, 0)
		expect(totalBankBefore - totalBankAfter).toBe(granted)
	})

	it("prioritizes current player when bank cannot pay full hex demand", () => {
		const board = generateBoard(99)
		if (!Result.isOk(board)) throw board.error

		let hexId = -1
		let targetTotal: number | null = null
		for (let h = 0; h < board.value.hexes.length; h++) {
			const hex = board.value.hexes[h]!
			if (hex.terrain === "desert" || hex.number === null) continue
			targetTotal = hex.number
			hexId = h
			break
		}
		expect(hexId).toBeGreaterThanOrEqual(0)
		const resource = productionForHex(board.value.hexes[hexId]!.terrain)!
		const intersections = intersectionsForHex(hexId)
		expect(intersections.length).toBeGreaterThanOrEqual(2)

		const state: GameState = {
			...twoPlayerGame(),
			phase: "playing",
			setupRound: null,
			setupStep: 0,
			setupPendingIntersection: null,
			board: board.value,
			buildings: [
				{ intersectionId: intersections[0]!, playerId: "p1", kind: "city" },
				{ intersectionId: intersections[1]!, playerId: "p2", kind: "city" },
			],
			roads: [],
			playerStates: initPlayerStates({
				...twoPlayerGame(),
				players: [
					{ userId: "p1", displayName: "P1", isHost: true, ready: true, color: "#e74c3c" },
					{ userId: "p2", displayName: "P2", isHost: false, ready: true, color: "#3498db" },
				],
			}),
			currentPlayerIndex: 0,
			hasRolled: false,
			bankStock: { ...initialBankStock(), [resource]: 3 },
		}

		const { state: produced, grants, hadShortfall } = applyDiceProduction(state, targetTotal!)
		expect(hadShortfall).toBe(true)
		expect(grants.get("p1")?.[resource]).toBe(2)
		expect(grants.get("p2")?.[resource] ?? 0).toBe(1)
		expect(produced.bankStock[resource]).toBe(0)
	})
})

describe("bank stock mutations", () => {
	it("returns build costs to the bank", () => {
		const state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!.userId
		const withResources: GameState = {
			...state,
			hasRolled: true,
			playerStates: state.playerStates.map(p =>
				p.userId === current ? { ...p, hand: addResources(emptyHand(), BUILD_COSTS.road) } : p,
			),
		}
		const edge = listBuildableRoadEdges(withResources, current)[0]
		expect(edge).toBeDefined()
		const before = withResources.bankStock.lumber
		const result = applyAction(withResources, { type: "build_road", edgeId: edge! }, current)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.bankStock.lumber).toBe(before + 1)
		expect(result.value.bankStock.brick).toBe(withResources.bankStock.brick + 1)
	})

	it("returns discarded cards to the bank", () => {
		let state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!.userId
		state = {
			...state,
			hasRolled: true,
			pendingDiscard: [current],
			playerStates: state.playerStates.map(p =>
				p.userId === current
					? { ...p, hand: addResources(emptyHand(), { lumber: 2, brick: 2 }) }
					: p,
			),
		}
		const before = state.bankStock.lumber
		const result = applyAction(
			state,
			{ type: "discard", cards: { ...emptyHand(), lumber: 2 } },
			current,
		)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.bankStock.lumber).toBe(before + 2)
		expect(result.value.pendingDiscard).not.toContain(current)
	})
})

describe("production stock", () => {
	it("starts each player with full piece supply", () => {
		const state = twoPlayerGame()
		for (const p of state.playerStates) {
			expect(p.productionStock).toEqual(PLAYER_PRODUCTION_LIMITS)
		}
		expect(state.devDeck).toHaveLength(DEV_CARDS_IN_BANK)
	})

	it("deducts setup placements from supply", () => {
		const state = completeSetup(twoPlayerGame())
		for (const p of state.playerStates) {
			expect(p.productionStock.roads).toBe(PLAYER_PRODUCTION_LIMITS.roads - 2)
			expect(p.productionStock.settlements).toBe(PLAYER_PRODUCTION_LIMITS.settlements - 2)
			expect(p.productionStock.cities).toBe(PLAYER_PRODUCTION_LIMITS.cities)
		}
	})

	it("returns a settlement to supply when upgrading to a city", () => {
		let state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!
		const settlement = state.buildings.find(
			b => b.playerId === current.userId && b.kind === "settlement",
		)!
		state = {
			...state,
			hasRolled: true,
			playerStates: state.playerStates.map(p =>
				p.userId === current.userId
					? { ...p, hand: addResources(emptyHand(), BUILD_COSTS.city) }
					: p,
			),
		}

		const before = state.playerStates.find(p => p.userId === current.userId)!.productionStock
		const result = applyAction(
			state,
			{ type: "build_city", intersectionId: settlement.intersectionId },
			current.userId,
		)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return

		const after = result.value.playerStates.find(p => p.userId === current.userId)!.productionStock
		expect(after.cities).toBe(before.cities - 1)
		expect(after.settlements).toBe(before.settlements + 1)
		expect(after.roads).toBe(before.roads)
	})

	it("rejects building when piece supply is exhausted", () => {
		let state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!
		state = {
			...state,
			hasRolled: true,
			playerStates: state.playerStates.map(p =>
				p.userId === current.userId
					? {
							...p,
							hand: addResources(emptyHand(), BUILD_COSTS.road),
							productionStock: { roads: 0, settlements: 5, cities: 4 },
						}
					: p,
			),
		}
		const edgeId = listBuildableRoadEdges(state, current.userId)[0]!
		const result = applyAction(state, { type: "build_road", edgeId }, current.userId)
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("InsufficientPiecesError")
	})

	it("rejects buying a dev card before rolling", () => {
		let state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!.userId
		state = {
			...state,
			hasRolled: false,
			devDeck: ["knight"],
			playerStates: state.playerStates.map(p =>
				p.userId === current ? { ...p, hand: addResources(emptyHand(), BUILD_COSTS.devCard) } : p,
			),
		}
		const result = applyAction(state, { type: "buy_dev_card" }, current)
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidActionError")
	})

	it("rejects buying a dev card when the bank deck is empty", () => {
		let state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!.userId
		state = {
			...state,
			hasRolled: true,
			devDeck: [],
			playerStates: state.playerStates.map(p =>
				p.userId === current ? { ...p, hand: addResources(emptyHand(), BUILD_COSTS.devCard) } : p,
			),
		}
		const result = applyAction(state, { type: "buy_dev_card" }, current)
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidActionError")
	})
})

describe("building", () => {
	it("builds a road when the player has lumber and brick", () => {
		const state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!
		const edgeId = listBuildableRoadEdges(state, current.userId)[0]!
		expect(edgeId).toBeDefined()

		const withResources: GameState = {
			...state,
			hasRolled: true,
			playerStates: state.playerStates.map(p =>
				p.userId === current.userId
					? { ...p, hand: addResources(emptyHand(), BUILD_COSTS.road), freeRoads: 0 }
					: p,
			),
		}

		const result = applyAction(withResources, { type: "build_road", edgeId }, current.userId)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.roads.some(r => r.edgeId === edgeId && r.playerId === current.userId)).toBe(
			true,
		)
		const p1 = result.value.playerStates.find(p => p.userId === current.userId)!
		expect(p1.hand.lumber).toBe(0)
		expect(p1.hand.brick).toBe(0)
		const setupRoads = 2
		expect(p1.productionStock.roads).toBe(PLAYER_PRODUCTION_LIMITS.roads - setupRoads - 1)
	})

	it("rejects settlement build when only road resources are available", () => {
		const state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!
		const withRoadOnly: GameState = {
			...state,
			hasRolled: true,
			playerStates: state.playerStates.map(p =>
				p.userId === current.userId
					? { ...p, hand: addResources(emptyHand(), BUILD_COSTS.road) }
					: p,
			),
		}

		const result = applyAction(
			withRoadOnly,
			{ type: "build_settlement", intersectionId: 20 },
			current.userId,
		)
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("InsufficientResourcesError")
	})
})

describe("robber on 7", () => {
	function playingWithSevenRoll(state: GameState): GameState {
		return {
			...state,
			phase: "playing",
			hasRolled: true,
			lastDice: [3, 4],
			pendingRobberMove: true,
			pendingDiscard: [],
		}
	}

	it("blocks end turn until robber is moved", () => {
		const state = playingWithSevenRoll(completeSetup(twoPlayerGame()))
		const current = getCurrentPlayer(state)!.userId
		const result = applyAction(state, { type: "end_turn" }, current)
		expect(Result.isError(result)).toBe(true)
		if (!Result.isError(result)) throw new Error("expected error")
		expect(result.error._tag).toBe("InvalidActionError")
	})

	it("blocks building until robber is moved", () => {
		const base = playingWithSevenRoll(completeSetup(twoPlayerGame()))
		const current = getCurrentPlayer(base)!.userId
		const state: GameState = {
			...base,
			playerStates: base.playerStates.map(p =>
				p.userId === current ? { ...p, hand: addResources(emptyHand(), BUILD_COSTS.road) } : p,
			),
		}
		const edgeId = listBuildableRoadEdges(state, current)[0]!
		const result = applyAction(state, { type: "build_road", edgeId }, current)
		expect(Result.isError(result)).toBe(true)
	})

	it("moves robber and clears pending flag", () => {
		const state = playingWithSevenRoll(completeSetup(twoPlayerGame()))
		const current = getCurrentPlayer(state)!.userId
		const newHex = state.board!.robberHexId === 0 ? 1 : 0
		const result = applyAction(state, { type: "move_robber", hexId: newHex }, current)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) throw new Error("expected ok")
		expect(result.value.board?.robberHexId).toBe(newHex)
		expect(result.value.pendingRobberMove).toBe(false)
		expect(result.value.actionLog).toContainEqual({
			kind: "moved_robber",
			userId: current,
			hexId: newHex,
		})
	})

	it("logs steal with resource visible only to thief and victim", () => {
		let state = playingWithSevenRoll(completeSetup(twoPlayerGame()))
		const thief = getCurrentPlayer(state)!.userId
		const victim = state.players.find(p => p.userId !== thief)!.userId
		const newHex = state.board!.robberHexId === 0 ? 1 : 0
		state = {
			...state,
			playerStates: state.playerStates.map(p =>
				p.userId === victim ? { ...p, hand: { ...emptyHand(), lumber: 3 } } : p,
			),
		}
		const result = applyAction(
			state,
			{ type: "move_robber", hexId: newHex, stealFrom: victim },
			thief,
		)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return

		const stole = result.value.actionLog.find(e => e.kind === "stole")
		expect(stole?.kind).toBe("stole")
		if (stole?.kind !== "stole") return
		expect(stole.thiefId).toBe(thief)
		expect(stole.victimId).toBe(victim)
		expect(stole.resource).toBeDefined()

		const thiefView = toPublicState(result.value, thief).actionLog.find(e => e.kind === "stole")
		const victimView = toPublicState(result.value, victim).actionLog.find(e => e.kind === "stole")
		expect(thiefView?.kind).toBe("stole")
		expect(victimView?.kind).toBe("stole")
		if (thiefView?.kind !== "stole") throw new Error("expected thief stole view")
		expect(thiefView.resource).toBe(stole.resource)
		if (victimView?.kind !== "stole") throw new Error("expected victim stole view")
		expect(victimView.resource).toBe(stole.resource)

		const redacted = redactActionLogForViewer(result.value.actionLog, "spectator")
		const hidden = redacted.find(e => e.kind === "stole")
		expect(hidden?.kind).toBe("stole")
		if (hidden?.kind !== "stole") throw new Error("expected redacted stole view")
		expect(hidden.resource).toBeUndefined()
	})

	it("requires chosen discard count when over 7 cards", () => {
		let state = completeSetup(twoPlayerGame())
		state = {
			...state,
			hasRolled: true,
			lastDice: [3, 4],
			pendingRobberMove: true,
			pendingDiscard: ["p1"],
			playerStates: state.playerStates.map(p =>
				p.userId === "p1"
					? {
							...p,
							hand: { lumber: 4, brick: 4, wool: 2, grain: 0, ore: 0 },
						}
					: p,
			),
		}
		const bad = applyAction(
			state,
			{ type: "discard", cards: { lumber: 1, brick: 0, wool: 0, grain: 0, ore: 0 } },
			"p1",
		)
		expect(Result.isError(bad)).toBe(true)
		const good = applyAction(
			state,
			{ type: "discard", cards: { lumber: 3, brick: 2, wool: 0, grain: 0, ore: 0 } },
			"p1",
		)
		expect(Result.isOk(good)).toBe(true)
		if (!Result.isOk(good)) throw new Error("expected ok")
		expect(good.value.pendingDiscard).not.toContain("p1")
	})
})

describe("game log", () => {
	it("logs setup placement and turn separators", () => {
		let state = twoPlayerGame()
		const playerId = currentPlayerId(state)
		const settlement = tryPlaceSettlement(state, 0)
		expect(Result.isOk(settlement)).toBe(true)
		if (!Result.isOk(settlement)) return
		state = settlement.value
		expect(state.actionLog).toContainEqual({
			kind: "built",
			userId: playerId,
			piece: "settlement",
		})

		const edge = INTERSECTION_EDGES[0]![0]!
		const road = tryPlaceRoad(state, edge)
		expect(Result.isOk(road)).toBe(true)
		if (!Result.isOk(road)) return
		expect(road.value.actionLog.some(e => e.kind === "turn_separator")).toBe(true)
		expect(road.value.actionLog.some(e => e.kind === "built" && e.piece === "road")).toBe(true)
	})

	it("logs dev card purchase without revealing the card type", () => {
		let state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!.userId
		state = {
			...state,
			hasRolled: true,
			devDeck: ["knight"],
			playerStates: state.playerStates.map(p =>
				p.userId === current ? { ...p, hand: addResources(emptyHand(), BUILD_COSTS.devCard) } : p,
			),
		}
		const result = applyAction(state, { type: "buy_dev_card" }, current)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.actionLog).toContainEqual({
			kind: "bought_dev_card",
			userId: current,
		})
		const otherId = state.playerStates.find(p => p.userId !== current)!.userId
		expect(toPublicState(result.value, otherId).actionLog).toContainEqual({
			kind: "bought_dev_card",
			userId: current,
		})
	})

	it("logs dice roll and end turn separator", () => {
		let state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!.userId
		const rolled = applyAction(state, { type: "roll_dice" }, current)
		expect(Result.isOk(rolled)).toBe(true)
		if (!Result.isOk(rolled)) return
		expect(rolled.value.actionLog.some(e => e.kind === "rolled")).toBe(true)

		let afterRoll = rolled.value
		if (afterRoll.pendingRobberMove && afterRoll.board) {
			const newHex = afterRoll.board.robberHexId === 0 ? 1 : 0
			const moved = applyAction(afterRoll, { type: "move_robber", hexId: newHex }, current)
			if (!Result.isOk(moved)) throw new Error("expected ok move_robber")
			afterRoll = moved.value
		}

		const ended = applyAction(afterRoll, { type: "end_turn" }, current)
		expect(Result.isOk(ended)).toBe(true)
		if (!Result.isOk(ended)) return
		const separators = ended.value.actionLog.filter(e => e.kind === "turn_separator")
		expect(separators.length).toBeGreaterThan(0)
	})

	it("logs when the robber blocks a rolled hex", () => {
		const board = generateBoard(42)
		if (!Result.isOk(board)) throw board.error

		let targetHexId = -1
		let targetTotal: number | null = null
		for (let h = 0; h < board.value.hexes.length; h++) {
			const hex = board.value.hexes[h]!
			if (hex.terrain === "desert" || hex.number === null) continue
			targetHexId = h
			targetTotal = hex.number
			break
		}
		expect(targetHexId).toBeGreaterThanOrEqual(0)

		let state = completeSetup(twoPlayerGame())
		state = {
			...state,
			board: { ...board.value, robberHexId: targetHexId },
			hasRolled: false,
			lastDice: null,
		}

		const current = getCurrentPlayer(state)!.userId
		let rolled: GameState | null = null
		for (let i = 0; i < 500; i++) {
			const res = applyAction(
				{ ...state, hasRolled: false, lastDice: null },
				{ type: "roll_dice" },
				current,
			)
			if (!Result.isOk(res)) continue
			const total = res.value.lastDice![0] + res.value.lastDice![1]
			if (total === targetTotal) {
				rolled = res.value
				break
			}
		}
		expect(rolled).not.toBeNull()
		expect(rolled!.actionLog).toContainEqual({
			kind: "robber_blocked_production",
			hexId: targetHexId,
		})
	})
})

describe("trading", () => {
	function playingReady(): GameState {
		const state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!.userId
		return {
			...state,
			hasRolled: true,
			playerStates: state.playerStates.map(p =>
				p.userId === current
					? {
							...p,
							hand: addResources(emptyHand(), {
								lumber: 4,
								brick: 4,
								grain: 2,
								wool: 2,
								ore: 2,
							}),
						}
					: p,
			),
		}
	}

	it("bank_trade updates hands and bank stock", () => {
		const state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const resource = "lumber" as const
		const rate = getResourceBankRate(getPlayerPortAccess(state, current), resource)
		const result = applyAction(
			state,
			{
				type: "bank_trade",
				give: { ...emptyHand(), [resource]: rate },
				receive: { ...emptyHand(), grain: 1 },
			},
			current,
		)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		const ps = result.value.playerStates.find(p => p.userId === current)!
		expect(ps.hand[resource]).toBe(4 - rate)
		expect(ps.hand.grain).toBe(3)
		expect(result.value.bankStock[resource]).toBe(state.bankStock[resource] + rate)
		expect(result.value.bankStock.grain).toBe(state.bankStock.grain - 1)
		expect(result.value.actionLog.some(e => e.kind === "bank_traded")).toBe(true)
	})

	it("offer_trade requires current turn", () => {
		const state = playingReady()
		const other = state.players.find(p => p.userId !== getCurrentPlayer(state)!.userId)!.userId
		const result = applyAction(
			state,
			{
				type: "offer_trade",
				offer: { ...emptyHand(), lumber: 1 },
				request: { ...emptyHand(), grain: 1 },
			},
			other,
		)
		expect(Result.isError(result)).toBe(true)
	})

	it("accept_trade records interest; confirm_trade completes swap", () => {
		let state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const other = state.players.find(p => p.userId !== current)!.userId
		state = {
			...state,
			playerStates: state.playerStates.map(p => {
				if (p.userId === current) {
					return { ...p, hand: addResources(emptyHand(), { wool: 1, brick: 0 }) }
				}
				if (p.userId === other) {
					return { ...p, hand: addResources(emptyHand(), { brick: 1, wool: 0 }) }
				}
				return p
			}),
		}
		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: { ...emptyHand(), wool: 1 },
				request: { ...emptyHand(), brick: 1 },
			},
			current,
		)
		expect(Result.isOk(offered)).toBe(true)
		if (!Result.isOk(offered)) return
		state = offered.value
		const offerId = state.activeTradeOffers[0]!.id
		const accepted = applyAction(state, { type: "accept_trade", offerId }, other)
		expect(Result.isOk(accepted)).toBe(true)
		if (!Result.isOk(accepted)) return
		state = accepted.value
		expect(state.activeTradeOffers[0]?.acceptedPlayerIds).toEqual([other])
		expect(Object.keys(state.activeTradeOffers[0]?.acceptorGiveByPlayerId ?? {})).toEqual([other])
		expect(state.activeTradeOffers[0]?.acceptorGiveByPlayerId[other]).toMatchObject({
			brick: 1,
		})
		const offererBefore = state.playerStates.find(p => p.userId === current)!
		expect(offererBefore.hand.wool).toBe(1)

		const confirmed = applyAction(
			state,
			{ type: "confirm_trade", offerId, withPlayerId: other },
			current,
		)
		expect(Result.isOk(confirmed)).toBe(true)
		if (!Result.isOk(confirmed)) return
		const offerer = confirmed.value.playerStates.find(p => p.userId === current)!
		const acceptor = confirmed.value.playerStates.find(p => p.userId === other)!
		expect(offerer.hand.wool).toBe(0)
		expect(offerer.hand.brick).toBe(1)
		expect(acceptor.hand.wool).toBe(1)
		expect(acceptor.hand.brick).toBe(0)
		const log = confirmed.value.actionLog.find(e => e.kind === "accepted_trade")
		expect(log).toBeDefined()
		if (!log || log.kind !== "accepted_trade") return
		expect(log.gave).toEqual(expect.objectContaining({ wool: 1 }))
		expect(log.took).toEqual(expect.objectContaining({ brick: 1 }))
	})

	it("confirm_trade lets initiator choose among multiple acceptors", () => {
		let state = {
			...completeSetup(threePlayerGame()),
			hasRolled: true,
		}
		const current = getCurrentPlayer(state)!.userId
		state = {
			...state,
			playerStates: state.playerStates.map(p =>
				p.userId === current ? { ...p, hand: addResources(emptyHand(), { wool: 1 }) } : p,
			),
		}
		const others = state.players.filter(p => p.userId !== current).map(p => p.userId)
		const otherA = others[0]!
		const otherB = others[1]!
		state = {
			...state,
			playerStates: state.playerStates.map(p => {
				if (p.userId === otherA) {
					return { ...p, hand: addResources(emptyHand(), { brick: 1 }) }
				}
				if (p.userId === otherB) {
					return { ...p, hand: addResources(emptyHand(), { brick: 1 }) }
				}
				return p
			}),
		}
		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: { ...emptyHand(), wool: 1 },
				request: { ...emptyHand(), brick: 1 },
			},
			current,
		)
		if (!Result.isOk(offered)) throw offered.error
		state = offered.value
		const offerId = state.activeTradeOffers[0]!.id
		const acceptA = applyAction(state, { type: "accept_trade", offerId }, otherA)
		if (!Result.isOk(acceptA)) throw acceptA.error
		state = acceptA.value
		const acceptB = applyAction(state, { type: "accept_trade", offerId }, otherB)
		if (!Result.isOk(acceptB)) throw acceptB.error
		state = acceptB.value
		expect(state.activeTradeOffers[0]?.acceptedPlayerIds).toEqual([otherA, otherB])
		expect(Object.keys(state.activeTradeOffers[0]?.acceptorGiveByPlayerId ?? {})).toHaveLength(2)

		const confirmed = applyAction(
			state,
			{ type: "confirm_trade", offerId, withPlayerId: otherB },
			current,
		)
		expect(Result.isOk(confirmed)).toBe(true)
		if (!Result.isOk(confirmed)) return
		const offerer = confirmed.value.playerStates.find(p => p.userId === current)!
		const acceptorB = confirmed.value.playerStates.find(p => p.userId === otherB)!
		const otherAState = confirmed.value.playerStates.find(p => p.userId === otherA)!
		expect(offerer.hand.brick).toBe(1)
		expect(acceptorB.hand.wool).toBe(1)
		expect(otherAState.hand.brick).toBe(1)
	})

	it("confirm_trade with requestAny requires take and moves both sides", () => {
		let state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const other = state.players.find(p => p.userId !== current)!.userId
		state = {
			...state,
			playerStates: state.playerStates.map(p => {
				if (p.userId === current) return { ...p, hand: addResources(emptyHand(), { wool: 1 }) }
				if (p.userId === other) return { ...p, hand: addResources(emptyHand(), { brick: 1 }) }
				return p
			}),
		}
		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: { ...emptyHand(), wool: 1 },
				request: emptyHand(),
				requestAny: true,
			},
			current,
		)
		expect(Result.isOk(offered)).toBe(true)
		if (!Result.isOk(offered)) return
		state = offered.value
		const offerId = state.activeTradeOffers[0]!.id
		const accepted = applyAction(state, { type: "accept_trade", offerId }, other)
		expect(Result.isOk(accepted)).toBe(true)
		if (!Result.isOk(accepted)) return
		state = accepted.value

		const missingTake = applyAction(
			state,
			{ type: "confirm_trade", offerId, withPlayerId: other },
			current,
		)
		expect(Result.isError(missingTake)).toBe(true)

		const confirmed = applyAction(
			state,
			{ type: "confirm_trade", offerId, withPlayerId: other, take: { ...emptyHand(), brick: 1 } },
			current,
		)
		expect(Result.isOk(confirmed)).toBe(true)
		if (!Result.isOk(confirmed)) return
		const offerer = confirmed.value.playerStates.find(p => p.userId === current)!
		const acceptor = confirmed.value.playerStates.find(p => p.userId === other)!
		expect(offerer.hand.wool).toBe(0)
		expect(offerer.hand.brick).toBe(1)
		expect(acceptor.hand.wool).toBe(1)
		expect(acceptor.hand.brick).toBe(0)
	})

	it("accept_trade with offerAny requires give payload", () => {
		let state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: emptyHand(),
				request: { ...emptyHand(), grain: 1 },
				offerAny: true,
			},
			current,
		)
		expect(Result.isOk(offered)).toBe(true)
		if (!Result.isOk(offered)) return
		state = offered.value
		const other = state.players.find(p => p.userId !== current)!.userId
		state = {
			...state,
			playerStates: state.playerStates.map(p => {
				if (p.userId === current) return { ...p, hand: addResources(p.hand, { grain: 1 }) }
				if (p.userId === other) return { ...p, hand: addResources(emptyHand(), { wool: 1 }) }
				return p
			}),
		}
		const bad = applyAction(
			state,
			{ type: "accept_trade", offerId: state.activeTradeOffers[0]!.id },
			other,
		)
		expect(Result.isError(bad)).toBe(true)
		const good = applyAction(
			state,
			{
				type: "accept_trade",
				offerId: state.activeTradeOffers[0]!.id,
				give: { ...emptyHand(), wool: 1 },
			},
			other,
		)
		expect(Result.isOk(good)).toBe(true)
		if (!Result.isOk(good)) return
		const offerId = good.value.activeTradeOffers[0]!.id
		const confirmed = applyAction(
			good.value,
			{ type: "confirm_trade", offerId, withPlayerId: other },
			current,
		)
		expect(Result.isOk(confirmed)).toBe(true)
	})

	it("confirmer can cancel a counter-offer addressed to them", () => {
		let state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const other = state.players.find(p => p.userId !== current)!.userId
		state = {
			...state,
			playerStates: state.playerStates.map(p => {
				if (p.userId === current) return { ...p, hand: addResources(emptyHand(), { wool: 1 }) }
				if (p.userId === other) return { ...p, hand: addResources(emptyHand(), { brick: 1 }) }
				return p
			}),
		}
		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: { ...emptyHand(), wool: 1 },
				request: { ...emptyHand(), brick: 1 },
			},
			current,
		)
		if (!Result.isOk(offered)) throw offered.error
		state = offered.value
		const parentId = state.activeTradeOffers[0]!.id
		const countered = applyAction(
			state,
			{
				type: "counter_trade",
				parentOfferId: parentId,
				offer: { ...emptyHand(), brick: 1 },
				request: { ...emptyHand(), wool: 1 },
			},
			other,
		)
		if (!Result.isOk(countered)) throw countered.error
		state = countered.value
		const counterOffer = state.activeTradeOffers.find(o => o.fromId === other)!
		const cancelled = applyAction(
			state,
			{ type: "cancel_trade", offerId: counterOffer.id },
			current,
		)
		expect(Result.isOk(cancelled)).toBe(true)
		if (!Result.isOk(cancelled)) return
		expect(cancelled.value.activeTradeOffers.some(o => o.id === counterOffer.id)).toBe(false)
	})

	it("reject_trade clears a prior acceptance", () => {
		let state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const other = state.players.find(p => p.userId !== current)!.userId
		state = {
			...state,
			playerStates: state.playerStates.map(p => {
				if (p.userId === current) return { ...p, hand: addResources(emptyHand(), { wool: 1 }) }
				if (p.userId === other) return { ...p, hand: addResources(emptyHand(), { brick: 1 }) }
				return p
			}),
		}
		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: { ...emptyHand(), wool: 1 },
				request: { ...emptyHand(), brick: 1 },
			},
			current,
		)
		if (!Result.isOk(offered)) throw offered.error
		state = offered.value
		const offerId = state.activeTradeOffers[0]!.id
		const accepted = applyAction(state, { type: "accept_trade", offerId }, other)
		if (!Result.isOk(accepted)) throw accepted.error
		expect(accepted.value.activeTradeOffers[0]?.acceptorGiveByPlayerId[other]).toBeDefined()

		const rejected = applyAction(state, { type: "reject_trade", offerId }, other)
		expect(Result.isOk(rejected)).toBe(true)
		if (!Result.isOk(rejected)) return
		expect(rejected.value.activeTradeOffers[0]?.acceptorGiveByPlayerId[other]).toBeUndefined()
	})

	it("reject_trade tracks per-player decline", () => {
		let state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: { ...emptyHand(), lumber: 1 },
				request: { ...emptyHand(), grain: 1 },
			},
			current,
		)
		if (!Result.isOk(offered)) throw offered.error
		state = offered.value
		const other = state.players.find(p => p.userId !== current)!.userId
		const rejected = applyAction(
			state,
			{ type: "reject_trade", offerId: state.activeTradeOffers[0]!.id },
			other,
		)
		expect(Result.isOk(rejected)).toBe(true)
		if (!Result.isOk(rejected)) return
		expect(rejected.value.activeTradeOffers).toHaveLength(0)
	})

	it("clears initiator offers on end_turn", () => {
		let state = playingReady()
		const current = getCurrentPlayer(state)!.userId
		const offered = applyAction(
			state,
			{
				type: "offer_trade",
				offer: { ...emptyHand(), lumber: 1 },
				request: { ...emptyHand(), grain: 1 },
			},
			current,
		)
		if (!Result.isOk(offered)) throw offered.error
		const ended = applyAction(offered.value, { type: "end_turn" }, current)
		expect(Result.isOk(ended)).toBe(true)
		if (!Result.isOk(ended)) return
		expect(ended.value.activeTradeOffers).toHaveLength(0)
	})
})

describe("dev card play", () => {
	function otherRobberHex(state: GameState): number {
		return state.board!.robberHexId === 0 ? 1 : 0
	}

	function activateAndMoveKnight(
		state: GameState,
		cardId: string,
		playerId: string,
		hexId?: number,
	) {
		const activated = applyAction(state, { type: "activate_knight", cardId }, playerId)
		if (Result.isError(activated)) return activated
		return applyAction(
			activated.value,
			{ type: "move_robber", hexId: hexId ?? otherRobberHex(activated.value) },
			playerId,
		)
	}

	function playingWithCard(
		state: GameState,
		card: { id: string; type: "knight" | "road_building" | "year_of_plenty" | "monopoly" },
	): GameState {
		const current = getCurrentPlayer(state)!.userId
		return {
			...state,
			hasRolled: false,
			lastDice: null,
			playerStates: state.playerStates.map(p =>
				p.userId === current
					? {
							...p,
							devCards: [{ id: card.id, type: card.type, playable: true }],
						}
					: p,
			),
		}
	}

	it("plays knight before rolling using cardId", () => {
		let state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "k1",
			type: "knight",
		})
		const current = getCurrentPlayer(state)!.userId
		const result = applyAction(state, { type: "activate_knight", cardId: "k1" }, current)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.hasRolled).toBe(false)
		expect(result.value.devCardPlayedThisTurn).toBe(true)
		expect(result.value.pendingRobberMove).toBe(true)
		expect(getCurrentPlayer(result.value)?.devCards).toHaveLength(0)
		expect(getPlayerState(result.value, current)?.knightsPlayed).toBe(1)
		expect(result.value.actionLog).toContainEqual({
			kind: "activated_dev_card",
			userId: current,
			cardType: "knight",
		})
	})

	it("awards largest army on knight activation before the robber is moved", () => {
		let state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "k1",
			type: "knight",
		})
		const current = getCurrentPlayer(state)!.userId
		state = {
			...state,
			playerStates: state.playerStates.map(p =>
				p.userId === current ? { ...p, knightsPlayed: 2 } : p,
			),
		}
		const result = applyAction(state, { type: "activate_knight", cardId: "k1" }, current)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.largestArmyPlayerId).toBe(current)
		expect(result.value.pendingRobberMove).toBe(true)
		expect(getPlayerState(result.value, current)?.knightsPlayed).toBe(3)
	})

	it("rejects a second dev card in the same turn", () => {
		let state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "k1",
			type: "knight",
		})
		const current = getCurrentPlayer(state)!.userId
		const newHex = otherRobberHex(state)
		const first = activateAndMoveKnight(state, "k1", current, newHex)
		expect(Result.isOk(first)).toBe(true)
		if (!Result.isOk(first)) return
		state = {
			...first.value,
			playerStates: first.value.playerStates.map(p =>
				p.userId === current
					? {
							...p,
							devCards: [{ id: "k2", type: "knight", playable: true }],
						}
					: p,
			),
		}
		const second = activateAndMoveKnight(state, "k2", current, newHex === 0 ? 1 : 0)
		expect(Result.isError(second)).toBe(true)
	})

	it("rejects a dev card after rolling when knight was played before the roll", () => {
		let state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "k1",
			type: "knight",
		})
		const current = getCurrentPlayer(state)!.userId
		const newHex = otherRobberHex(state)
		const afterKnight = activateAndMoveKnight(state, "k1", current, newHex)
		expect(Result.isOk(afterKnight)).toBe(true)
		if (!Result.isOk(afterKnight)) return
		expect(afterKnight.value.devCardPlayedThisTurn).toBe(true)

		state = {
			...afterKnight.value,
			playerStates: afterKnight.value.playerStates.map(p =>
				p.userId === current
					? {
							...p,
							devCards: [{ id: "m1", type: "monopoly", playable: true }],
						}
					: p,
			),
		}
		const rolled = applyAction(state, { type: "roll_dice" }, current)
		expect(Result.isOk(rolled)).toBe(true)
		if (!Result.isOk(rolled)) return
		expect(rolled.value.devCardPlayedThisTurn).toBe(true)

		const monopoly = applyAction(
			rolled.value,
			{ type: "play_monopoly", cardId: "m1", resource: "lumber" },
			current,
		)
		expect(Result.isError(monopoly)).toBe(true)
	})

	it("rejects monopoly while robber move is pending", () => {
		let state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "m1",
			type: "monopoly",
		})
		state = { ...state, pendingRobberMove: true, hasRolled: true, lastDice: [3, 4] }
		const current = getCurrentPlayer(state)!.userId
		const result = applyAction(
			state,
			{ type: "play_monopoly", cardId: "m1", resource: "lumber" },
			current,
		)
		expect(Result.isError(result)).toBe(true)
	})

	it("knight during pending robber move clears the flag", () => {
		let state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "k1",
			type: "knight",
		})
		state = { ...state, pendingRobberMove: true, hasRolled: true, lastDice: [3, 4] }
		const current = getCurrentPlayer(state)!.userId
		const result = activateAndMoveKnight(state, "k1", current)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.pendingRobberMove).toBe(false)
	})

	it("rejects non-knight dev cards before rolling", () => {
		let state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "m1",
			type: "monopoly",
		})
		const current = getCurrentPlayer(state)!.userId
		const monopoly = applyAction(
			state,
			{ type: "play_monopoly", cardId: "m1", resource: "lumber" },
			current,
		)
		expect(Result.isError(monopoly)).toBe(true)

		state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "y1",
			type: "year_of_plenty",
		})
		const yearOfPlenty = applyAction(
			state,
			{
				type: "play_year_of_plenty",
				cardId: "y1",
				resources: ["lumber", "grain"],
			},
			current,
		)
		expect(Result.isError(yearOfPlenty)).toBe(true)

		state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "r1",
			type: "road_building",
		})
		const edges = listBuildableRoadEdges(state, current)
		const roadBuilding = applyAction(
			state,
			{ type: "play_road_building", cardId: "r1", edgeId: edges[0]! },
			current,
		)
		expect(Result.isError(roadBuilding)).toBe(true)
	})

	it("year of plenty debits the bank and logs took", () => {
		let state: GameState = {
			...playingWithCard(completeSetup(twoPlayerGame()), {
				id: "y1",
				type: "year_of_plenty",
			}),
			hasRolled: true,
			lastDice: [3, 4],
		}
		const current = getCurrentPlayer(state)!.userId
		const lumberBefore = state.bankStock.lumber
		const result = applyAction(
			state,
			{
				type: "play_year_of_plenty",
				cardId: "y1",
				resources: ["lumber", "grain"],
			},
			current,
		)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.bankStock.lumber).toBe(lumberBefore - 1)
		expect(result.value.actionLog).toContainEqual(
			expect.objectContaining({
				kind: "got_resources",
				userId: current,
				resources: { lumber: 1, grain: 1 },
				source: "year_of_plenty",
			}),
		)
	})

	it("road building builds and logs each road separately", () => {
		let state: GameState = {
			...playingWithCard(completeSetup(twoPlayerGame()), {
				id: "r1",
				type: "road_building",
			}),
			hasRolled: true,
			lastDice: [3, 4],
		}
		const current = getCurrentPlayer(state)!.userId
		const edges = listBuildableRoadEdges(state, current)
		expect(edges.length).toBeGreaterThanOrEqual(2)

		const first = applyAction(
			state,
			{ type: "play_road_building", cardId: "r1", edgeId: edges[0]! },
			current,
		)
		expect(Result.isOk(first)).toBe(true)
		if (!Result.isOk(first)) return
		expect(first.value.roadBuildingPending).toEqual({
			userId: current,
			buildsRemaining: 1,
		})
		expect(first.value.roads.some(r => r.edgeId === edges[0])).toBe(true)
		expect(first.value.actionLog.at(-2)).toEqual({
			kind: "activated_dev_card",
			userId: current,
			cardType: "road_building",
		})
		expect(first.value.actionLog.at(-1)).toEqual({
			kind: "built",
			userId: current,
			piece: "road",
		})

		const secondEdges = listBuildableRoadEdges(first.value, current)
		const secondEdge = secondEdges.find(e => e !== edges[0]) ?? secondEdges[0]!
		const second = applyAction(
			first.value,
			{ type: "place_road_building", edgeId: secondEdge },
			current,
		)
		expect(Result.isOk(second)).toBe(true)
		if (!Result.isOk(second)) return
		expect(second.value.roadBuildingPending).toBeNull()
		expect(second.value.actionLog.at(-1)).toEqual({
			kind: "built",
			userId: current,
			piece: "road",
		})
	})

	it("rejects unknown cardId", () => {
		const state = playingWithCard(completeSetup(twoPlayerGame()), {
			id: "k1",
			type: "knight",
		})
		const current = getCurrentPlayer(state)!.userId
		const result = applyAction(state, { type: "activate_knight", cardId: "missing" }, current)
		expect(Result.isError(result)).toBe(true)
	})
})

describe("victory threshold", () => {
	function playingNearVictory(totalVpBeforeBuy: number): { state: GameState; currentId: string } {
		let state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!
		const publicVp = state.buildings
			.filter(b => b.playerId === current.userId)
			.reduce((sum, b) => sum + (b.kind === "settlement" ? 1 : 2), 0)
		const hiddenVp = Math.max(0, totalVpBeforeBuy - publicVp)
		state = {
			...state,
			hasRolled: true,
			settings: { ...state.settings, victoryPoints: 10 },
			devDeck: ["victory_point", ...state.devDeck],
			playerStates: state.playerStates.map(p =>
				p.userId === current.userId
					? {
							...p,
							victoryPointCards: hiddenVp,
							hand: addResources(emptyHand(), BUILD_COSTS.devCard),
						}
					: p,
			),
		}
		return { state, currentId: current.userId }
	}

	it("does not finish the game until the VP threshold is reached", () => {
		const { state, currentId } = playingNearVictory(8)
		const result = applyAction(state, { type: "buy_dev_card" }, currentId)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.phase).toBe("playing")
		expect(result.value.winnerId).toBeNull()
	})

	it("auto-ends the turn and finishes when reaching the VP threshold", () => {
		const { state, currentId } = playingNearVictory(9)
		const result = applyAction(state, { type: "buy_dev_card" }, currentId)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.phase).toBe("finished")
		expect(result.value.winnerId).toBe(currentId)
	})

	it("does not declare a winner when ending a turn without reaching the VP threshold", () => {
		let state = completeSetup(twoPlayerGame())
		const current = getCurrentPlayer(state)!
		state = { ...state, hasRolled: true }

		const result = applyAction(state, { type: "end_turn" }, current.userId)
		expect(Result.isOk(result)).toBe(true)
		if (!Result.isOk(result)) return
		expect(result.value.phase).toBe("playing")
		expect(result.value.winnerId).toBeNull()
	})
})
