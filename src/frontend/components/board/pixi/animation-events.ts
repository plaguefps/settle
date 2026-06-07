import type { GameAnimationEvent } from "@/frontend/components/board/pixi/types"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { producingHexIdsForTotal } from "@/frontend/components/board/pixi/board-scene-adapter"
import { getPlayersOnHex } from "@/shared/game/building/validators"
import { TERRAIN_TO_RESOURCE, type Resource } from "@/shared/game/types"

function partialHandEntries(hand: Partial<Record<Resource, number>>): [Resource, number][] {
	return (Object.entries(hand) as [Resource, number][]).filter(([, n]) => n > 0)
}

/** Builds per-hex grants for a player's dice production. */
export function hexGrantsForPlayerProduction(
	board: ReadonlyBoardSnapshot,
	gameState: GamePublicState,
	total: number,
	playerId: string,
	resources: Partial<Record<Resource, number>>,
): { hexId: number; resource: Resource; amount: number }[] {
	const producingHexes = producingHexIdsForTotal(board, total)
	const grants: { hexId: number; resource: Resource; amount: number }[] = []
	const remaining = new Map(partialHandEntries(resources))

	for (const hexId of producingHexes) {
		const terrain = board.hexes[hexId]?.terrain
		if (!terrain || terrain === "desert") continue
		const resource = TERRAIN_TO_RESOURCE[terrain]
		const producers = getPlayersOnHex({ buildings: [...gameState.buildings] }, hexId)
		const playerAmount = producers.find(p => p.playerId === playerId)?.amount ?? 0
		if (playerAmount <= 0) continue
		const left = remaining.get(resource) ?? 0
		if (left <= 0) continue
		const amount = Math.min(left, playerAmount)
		remaining.set(resource, left - amount)
		grants.push({ hexId, resource, amount })
	}

	for (const [resource, amount] of remaining) {
		if (amount <= 0 || producingHexes.length === 0) continue
		const fallbackHex = producingHexes.find(hexId => {
			const terrain = board.hexes[hexId]?.terrain
			return terrain && terrain !== "desert" && TERRAIN_TO_RESOURCE[terrain] === resource
		})
		if (fallbackHex !== undefined) grants.push({ hexId: fallbackHex, resource, amount })
	}

	return grants
}

function logEntryToAnimation(
	entry: GameLogEntry,
	ctx: {
		board: ReadonlyBoardSnapshot | null
		gameState: GamePublicState
		lastDiceTotal: number | null
		previousRobberHexId: number | null
	},
): GameAnimationEvent[] {
	switch (entry.kind) {
		case "rolled": {
			const total = entry.dice[0] + entry.dice[1]
			const highlightedHexIds =
				ctx.board && total !== 7 ? producingHexIdsForTotal(ctx.board, total) : []
			return [
				{
					type: "diceRolled",
					playerId: entry.userId,
					dice: entry.dice,
					total,
					highlightedHexIds,
				},
			]
		}
		case "got_resources": {
			if (
				entry.source !== "dice" ||
				!ctx.board ||
				ctx.lastDiceTotal === null ||
				ctx.lastDiceTotal === 7
			) {
				return []
			}
			return [
				{
					type: "resourcesProduced",
					playerId: entry.userId,
					resources: entry.resources,
					hexGrants: hexGrantsForPlayerProduction(
						ctx.board,
						ctx.gameState,
						ctx.lastDiceTotal,
						entry.userId,
						entry.resources,
					),
				},
			]
		}
		case "discarded":
			return [{ type: "resourcesDiscarded", playerId: entry.userId, resources: entry.resources }]
		case "accepted_trade":
			return [
				{
					type: "tradeCompleted",
					fromPlayerId: entry.fromUserId,
					toPlayerId: entry.toUserId,
					fromGives: entry.gave,
					toGives: entry.took,
				},
			]
		case "bank_traded":
			return [
				{
					type: "tradeCompleted",
					fromPlayerId: entry.userId,
					toPlayerId: "bank",
					fromGives: entry.gave,
					toGives: entry.took,
				},
			]
		case "moved_robber":
			return [
				{
					type: "robberMoved",
					playerId: entry.userId,
					hexId: entry.hexId,
					fromHexId: ctx.previousRobberHexId ?? entry.hexId,
				},
			]
		case "stole":
			if (entry.source !== "robber" || !entry.victimId) return []
			return [
				{
					type: "resourceStolen",
					thiefId: entry.thiefId,
					victimId: entry.victimId,
					resource: entry.resource ?? null,
				},
			]
		case "built":
			return [
				{
					type: "buildPlaced",
					playerId: entry.userId,
					piece: entry.piece,
				},
			]
		default:
			return []
	}
}

/** Derives visual animation events from newly appended action-log entries. */
export function animationEventsFromLogDiff(
	prevLog: readonly GameLogEntry[],
	nextLog: readonly GameLogEntry[],
	gameState: GamePublicState,
	previousRobberHexId: number | null,
): GameAnimationEvent[] {
	if (nextLog.length <= prevLog.length) return []

	const board = gameState.board
	const events: GameAnimationEvent[] = []
	let lastDiceTotal: number | null = gameState.lastDice
		? gameState.lastDice[0] + gameState.lastDice[1]
		: null
	let robberHexId = previousRobberHexId

	for (let i = prevLog.length; i < nextLog.length; i++) {
		const entry = nextLog[i]!
		const robberBeforeMove = robberHexId
		if (entry.kind === "rolled") {
			lastDiceTotal = entry.dice[0] + entry.dice[1]
		}

		events.push(
			...logEntryToAnimation(entry, {
				board,
				gameState,
				lastDiceTotal,
				previousRobberHexId: robberBeforeMove,
			}),
		)

		if (entry.kind === "moved_robber") {
			robberHexId = entry.hexId
		}
	}

	return events
}

/** Emits a turn-changed animation when the active player changes. */
export function turnChangedEvent(
	previousPlayerId: string | null,
	nextPlayerId: string | null,
): GameAnimationEvent | null {
	if (!nextPlayerId || previousPlayerId === nextPlayerId) return null
	return { type: "turnChanged", playerId: nextPlayerId }
}
