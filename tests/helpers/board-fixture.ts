import { generateBoard } from "@/shared/game/board/generate"
import { createInitialGameStateForTest } from "@/shared/game/core/state-types"
import { runOk } from "./effect"

export function testBoard(seed = 42) {
	return runOk(generateBoard(seed))
}

export function testGameState(playerCount = 3) {
	const state = createInitialGameStateForTest("room-test", "Test Room", "host-1", "Host", {})
	while (state.players.length < playerCount) {
		const i = state.players.length
		state.players.push({
			userId: `player-${i}`,
			displayName: `Player ${i + 1}`,
			isHost: false,
			ready: true,
			color: state.players[i - 1]?.color ?? "#cc0000",
			isBot: false,
		})
	}
	while (state.playerStates.length < playerCount) {
		const p = state.players[state.playerStates.length]
		if (!p) break
		state.playerStates.push({
			userId: p.userId,
			displayName: p.displayName,
			color: p.color,
			hand: { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 },
			devCards: [],
			knightsPlayed: 0,
			freeRoads: 0,
			victoryPointCards: 0,
			productionStock: { roads: 15, settlements: 5, cities: 4 },
		})
	}
	return state
}
