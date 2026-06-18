import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { resourceCountInRecord } from "@/shared/game/rules/bank-production"
import { RESOURCES, type Resource } from "@/shared/game/types"

const PRODUCED_SOURCES = new Set(["dice", "setup", "year_of_plenty"])

export type PlayerOverviewRow = {
	userId: string
	displayName: string
	roadsBuilt: number
	settlementsBuilt: number
	citiesBuilt: number
	victoryPointCards: number | null
	knightsPlayed: number
}

export type DiceRollBucket = {
	total: number
	count: number
}

export type ResourceProducedBucket = {
	resource: Resource
	label: string
	count: number
}

export type PlayerResourceSourceRow = {
	userId: string
	displayName: string
	produced: number
	trading: number
	stolen: number
	topSource: "produced" | "trading" | "stolen"
}

export type GameAnalytics = {
	overview: PlayerOverviewRow[]
	diceRolls: DiceRollBucket[]
	resourcesProduced: ResourceProducedBucket[]
	resourceSources: PlayerResourceSourceRow[]
}

type ComputeGameAnalyticsInput = {
	publicState: GamePublicState
	actionLog: readonly GameLogEntry[]
	viewerUserId: string
	viewerTotalVictoryPoints?: number
}

type BuildingCounts = {
	roads: number
	settlements: number
	cities: number
}

function resourceLabel(resource: Resource): string {
	return resource.charAt(0).toUpperCase() + resource.slice(1)
}

function sumPartialHand(resources: Partial<Record<Resource, number>>): number {
	return resourceCountInRecord(resources)
}

function resolveVictoryPointCards(
	publicState: GamePublicState,
	userId: string,
	viewerUserId: string,
	viewerTotalVictoryPoints: number | undefined,
): number | null {
	const publicPlayer = publicState.playerStates.find(p => p.userId === userId)
	if (!publicPlayer) return null

	if (publicState.phase === "finished" && publicPlayer.victoryPointCards != null) {
		return publicPlayer.victoryPointCards
	}

	if (userId === viewerUserId && viewerTotalVictoryPoints != null) {
		return Math.max(0, viewerTotalVictoryPoints - publicPlayer.victoryPoints)
	}

	return null
}

function indexBuildingCounts(publicState: GamePublicState): Map<string, BuildingCounts> {
	const counts = new Map<string, BuildingCounts>()
	for (const player of publicState.playerStates) {
		counts.set(player.userId, { roads: 0, settlements: 0, cities: 0 })
	}
	for (const road of publicState.roads) {
		const entry = counts.get(road.playerId)
		if (entry) entry.roads += 1
	}
	for (const building of publicState.buildings) {
		const entry = counts.get(building.playerId)
		if (!entry) continue
		if (building.kind === "settlement") entry.settlements += 1
		else entry.cities += 1
	}
	return counts
}

function accumulateResourceLogEntry(
	entry: GameLogEntry,
	producedByResource: Record<Resource, number>,
	producedByPlayer: Map<string, number>,
	tradingByPlayer: Map<string, number>,
	stolenByPlayer: Map<string, number>,
): void {
	switch (entry.kind) {
		case "got_resources": {
			if (!entry.source || !PRODUCED_SOURCES.has(entry.source)) return
			const amount = sumPartialHand(entry.resources)
			producedByPlayer.set(entry.userId, (producedByPlayer.get(entry.userId) ?? 0) + amount)
			for (const resource of RESOURCES) {
				const count = entry.resources[resource] ?? 0
				if (count > 0) producedByResource[resource] += count
			}
			return
		}
		case "bank_traded": {
			const received = sumPartialHand(entry.took)
			tradingByPlayer.set(entry.userId, (tradingByPlayer.get(entry.userId) ?? 0) + received)
			return
		}
		case "accepted_trade": {
			const offererReceived = sumPartialHand(entry.took)
			const acceptorReceived = sumPartialHand(entry.gave)
			tradingByPlayer.set(
				entry.fromUserId,
				(tradingByPlayer.get(entry.fromUserId) ?? 0) + offererReceived,
			)
			tradingByPlayer.set(
				entry.toUserId,
				(tradingByPlayer.get(entry.toUserId) ?? 0) + acceptorReceived,
			)
			return
		}
		case "stole": {
			const amount = entry.amount ?? 1
			stolenByPlayer.set(entry.thiefId, (stolenByPlayer.get(entry.thiefId) ?? 0) + amount)
			return
		}
		case "turn_separator":
		case "built":
		case "rolled":
		case "hex_produced":
		case "insufficient_stock":
		case "robber_blocked_production":
		case "discarded":
		case "moved_robber":
		case "bought_dev_card":
		case "activated_dev_card":
		case "offered_trade":
		case "player_disconnected":
		case "player_reconnected":
			return
		default: {
			const _exhaustive: never = entry
			return _exhaustive
		}
	}
}

/** Aggregates mid-game and end-game analytics from board state and the viewer action log. */
export function computeGameAnalytics(input: ComputeGameAnalyticsInput): GameAnalytics {
	const { publicState, actionLog, viewerUserId, viewerTotalVictoryPoints } = input
	const buildingCounts = indexBuildingCounts(publicState)

	const overview: PlayerOverviewRow[] = publicState.playerStates.map(player => {
		const counts = buildingCounts.get(player.userId) ?? { roads: 0, settlements: 0, cities: 0 }
		return {
			userId: player.userId,
			displayName: player.displayName,
			roadsBuilt: counts.roads,
			settlementsBuilt: counts.settlements,
			citiesBuilt: counts.cities,
			victoryPointCards: resolveVictoryPointCards(
				publicState,
				player.userId,
				viewerUserId,
				viewerTotalVictoryPoints,
			),
			knightsPlayed: player.knightsPlayed,
		}
	})

	const diceCounts = new Map<number, number>()
	for (let total = 2; total <= 12; total++) {
		diceCounts.set(total, 0)
	}
	for (const entry of actionLog) {
		if (entry.kind !== "rolled") continue
		const total = entry.dice[0] + entry.dice[1]
		diceCounts.set(total, (diceCounts.get(total) ?? 0) + 1)
	}
	const diceRolls: DiceRollBucket[] = Array.from(diceCounts.entries()).map(([total, count]) => ({
		total,
		count,
	}))

	const producedByResource = Object.fromEntries(RESOURCES.map(r => [r, 0])) as Record<
		Resource,
		number
	>
	const producedByPlayer = new Map<string, number>()
	const tradingByPlayer = new Map<string, number>()
	const stolenByPlayer = new Map<string, number>()

	for (const player of publicState.playerStates) {
		producedByPlayer.set(player.userId, 0)
		tradingByPlayer.set(player.userId, 0)
		stolenByPlayer.set(player.userId, 0)
	}

	for (const entry of actionLog) {
		accumulateResourceLogEntry(
			entry,
			producedByResource,
			producedByPlayer,
			tradingByPlayer,
			stolenByPlayer,
		)
	}

	const resourcesProduced: ResourceProducedBucket[] = RESOURCES.map(resource => ({
		resource,
		label: resourceLabel(resource),
		count: producedByResource[resource],
	}))

	const resourceSources: PlayerResourceSourceRow[] = publicState.playerStates.map(player => {
		const produced = producedByPlayer.get(player.userId) ?? 0
		const trading = tradingByPlayer.get(player.userId) ?? 0
		const stolen = stolenByPlayer.get(player.userId) ?? 0
		// Ties keep the first source in list order (produced > trading > stolen).
		const topSource = (
			[
				["produced", produced],
				["trading", trading],
				["stolen", stolen],
			] as const
		).reduce((best, current) => (current[1] > best[1] ? current : best), [
			"produced",
			produced,
		] as const)[0]

		return {
			userId: player.userId,
			displayName: player.displayName,
			produced,
			trading,
			stolen,
			topSource,
		}
	})

	return { overview, diceRolls, resourcesProduced, resourceSources }
}
