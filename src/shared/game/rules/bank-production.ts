import type { GameState } from "@/shared/game/protocol/state/game"
import type { PlayerId, UserId } from "@/shared/types/ids"
import { getPlayersOnHex, productionForHex } from "@/shared/game/building/validators"
import {
	addResources,
	debitBank,
	RESOURCES,
	type Resource,
	type ResourceHand,
} from "@/shared/game/types"
import { playerIdToUserId } from "@/shared/types/ids"

/** Hex producer. */
export type HexProducer = { playerId: PlayerId; amount: number }

/** Player priority user ids. */
export function playerPriorityUserIds(state: GameState): UserId[] {
	const n = state.playerStates.length
	if (n === 0) return []
	const order: UserId[] = []
	for (let i = 0; i < n; i++) {
		const idx = (state.currentPlayerIndex + i) % n
		const id = state.playerStates[idx]?.userId
		if (id) order.push(id)
	}
	return order
}

/** Sort producers by priority. */
export function sortProducersByPriority(
	producers: HexProducer[],
	priorityIds: UserId[],
): HexProducer[] {
	const rank = new Map(priorityIds.map((id, i) => [id, i]))
	return [...producers].sort((a, b) => {
		const ra = rank.get(playerIdToUserId(a.playerId)) ?? priorityIds.length
		const rb = rank.get(playerIdToUserId(b.playerId)) ?? priorityIds.length
		return ra - rb
	})
}

/** Distribute up to `stock` cards of one resource across producers (round-robin by priority). */
export function distributeHexProduction(
	stock: number,
	producers: HexProducer[],
	priorityIds: UserId[],
): { grants: Map<UserId, number>; distributed: number; shortfall: boolean } {
	const sorted = sortProducersByPriority(producers, priorityIds)
	const demand = sorted.reduce((sum, p) => sum + p.amount, 0)
	const grants = new Map<UserId, number>()
	if (demand === 0 || stock === 0) {
		return { grants, distributed: 0, shortfall: demand > 0 && stock < demand }
	}

	const remaining = new Map(sorted.map(p => [p.playerId, p.amount]))
	let left = stock
	let shortfall = stock < demand

	while (left > 0) {
		let gave = false
		for (const { playerId } of sorted) {
			const need = remaining.get(playerId) ?? 0
			if (need <= 0) continue
			remaining.set(playerId, need - 1)
			const grantUserId = playerIdToUserId(playerId)
			grants.set(grantUserId, (grants.get(grantUserId) ?? 0) + 1)
			left -= 1
			gave = true
			if (left === 0) break
		}
		if (!gave) break
	}

	const distributed = [...grants.values()].reduce((a, b) => a + b, 0)
	if (distributed < demand) shortfall = true

	return { grants, distributed, shortfall }
}

function mergeGrant(
	target: Map<UserId, Partial<ResourceHand>>,
	playerId: UserId,
	resource: Resource,
	count: number,
): void {
	const existing = target.get(playerId) ?? {}
	existing[resource] = (existing[resource] ?? 0) + count
	target.set(playerId, existing)
}

/** Per-hex production grant (animation telemetry). */
export type HexProductionGrant = {
	userId: UserId
	resource: Resource
	amount: number
}

/** Per-hex production event (animation telemetry). */
export type HexProductionEvent = {
	hexId: number
	grants: HexProductionGrant[]
}

/** Apply dice production. */
export function applyDiceProduction(
	state: GameState,
	diceTotal: number,
): {
	state: GameState
	grants: Map<UserId, Partial<ResourceHand>>
	hadShortfall: boolean
	robberBlockedHexIds: number[]
	hexProductions: HexProductionEvent[]
} {
	const grants = new Map<UserId, Partial<ResourceHand>>()
	const hexProductions: HexProductionEvent[] = []
	if (!state.board) {
		return { state, grants, hadShortfall: false, robberBlockedHexIds: [], hexProductions }
	}

	let bankStock = { ...state.bankStock }
	let hadShortfall = false
	const robberBlockedHexIds: number[] = []
	const priorityIds = playerPriorityUserIds(state)

	for (let hexId = 0; hexId < state.board.hexes.length; hexId++) {
		const hex = state.board.hexes[hexId]
		if (hex?.number !== diceTotal) continue
		if (hexId === state.board.robberHexId) {
			robberBlockedHexIds.push(hexId)
			continue
		}
		const resource = productionForHex(hex.terrain)
		if (!resource) continue

		const producers = getPlayersOnHex(state, hexId)
		if (producers.length === 0) continue

		const available = bankStock[resource] ?? 0
		const {
			grants: hexGrants,
			distributed,
			shortfall,
		} = distributeHexProduction(available, producers, priorityIds)
		if (shortfall) hadShortfall = true

		if (distributed > 0) {
			bankStock = debitBank(bankStock, { [resource]: distributed })
			const hexGrantList: HexProductionGrant[] = []
			for (const [userId, count] of hexGrants) {
				mergeGrant(grants, userId, resource, count)
				hexGrantList.push({ userId, resource, amount: count })
			}
			hexProductions.push({ hexId, grants: hexGrantList })
		}
	}

	if (grants.size === 0) {
		return {
			state: { ...state, bankStock },
			grants,
			hadShortfall,
			robberBlockedHexIds,
			hexProductions,
		}
	}

	const playerStates = state.playerStates.map(p => {
		const delta = grants.get(p.userId)
		if (!delta) return p
		return { ...p, hand: addResources(p.hand, delta) }
	})

	return {
		state: { ...state, bankStock, playerStates },
		grants,
		hadShortfall,
		robberBlockedHexIds,
		hexProductions,
	}
}

/** Resource count in record. */
export function resourceCountInRecord(resources: Partial<ResourceHand>): number {
	return RESOURCES.reduce((sum, r) => sum + (resources[r] ?? 0), 0)
}
