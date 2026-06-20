import type { FlySpec } from "@/frontend/game-animation/fly-runner"
import type { ReadonlyBoardSnapshot } from "@/shared/game/protocol/state/board"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import type { UserId } from "@/shared/types/ids"
import {
	PRODUCTION_STAGGER_MS,
	productionSpawnOffset,
	STAGGER_MS,
} from "@/frontend/game-animation/animation-state"
import { hexIdToBitmap } from "@/frontend/game-animation/board-projection"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"

type AnimationAnchorRegistry = {
	getAnchor: (id: string) => HTMLElement | null
	playerAnchorId: (userId: UserId) => string
	resourceSlotAnchorId: (userId: UserId, resource: string) => string
}

export type AnimationLogDispatcherDeps = {
	board: ReadonlyBoardSnapshot | null
	viewerUserId: UserId | null
	anchorRegistry: AnimationAnchorRegistry
	resolveAnchorBitmap: (anchorId: string, fallbackHexId?: number) => { x: number; y: number }
	resolveProductionFlyTarget: (
		userId: UserId,
		resource: Resource,
	) => { x: number; y: number } | null
	enqueue: (task: () => Promise<void>) => void
	spawnFlyBatch: (specs: FlySpec[]) => Promise<void>
	highlightHexes: (hexIds: number[]) => void
	deferViewerProduction: (amounts: Partial<ResourceHand>) => void
	commitViewerResource: (resource: Resource) => void
}

function buildProductionFlySpecs(
	entries: ReadonlyArray<{
		hexId: number
		grants: readonly { userId: UserId; resource: Resource; amount: number }[]
	}>,
	deps: AnimationLogDispatcherDeps,
): FlySpec[] {
	const specs: FlySpec[] = []
	let staggerIndex = 0

	for (const { hexId, grants } of entries) {
		const baseFrom = hexIdToBitmap(hexId)
		for (const grant of grants) {
			const to =
				deps.resolveProductionFlyTarget(grant.userId, grant.resource) ??
				deps.resolveAnchorBitmap(deps.anchorRegistry.playerAnchorId(grant.userId))
			for (let i = 0; i < grant.amount; i++) {
				const offset = productionSpawnOffset(i, grant.amount)
				specs.push({
					resource: grant.resource,
					from: { x: baseFrom.x + offset.x, y: baseFrom.y + offset.y },
					to,
					startDelayMs: staggerIndex * PRODUCTION_STAGGER_MS,
					onComplete:
						deps.viewerUserId === grant.userId
							? () => deps.commitViewerResource(grant.resource)
							: undefined,
				})
				staggerIndex++
			}
		}
	}

	return specs
}

function scheduleProductionBatch(
	entries: ReadonlyArray<{
		hexId: number
		grants: readonly { userId: UserId; resource: Resource; amount: number }[]
	}>,
	deps: AnimationLogDispatcherDeps,
) {
	const specs = buildProductionFlySpecs(entries, deps)
	if (specs.length === 0) return

	const viewerDefer: Partial<ResourceHand> = {}
	for (const spec of specs) {
		if (!spec.onComplete) continue
		viewerDefer[spec.resource] = (viewerDefer[spec.resource] ?? 0) + 1
	}

	if (Object.values(viewerDefer).some(c => (c ?? 0) > 0)) {
		deps.deferViewerProduction(viewerDefer)
	}

	deps.enqueue(async () => {
		await deps.spawnFlyBatch(specs)
	})
}

function resolvePlayerFlyTarget(
	userId: UserId,
	resource: Resource,
	deps: AnimationLogDispatcherDeps,
): { x: number; y: number } {
	return (
		deps.resolveProductionFlyTarget(userId, resource) ??
		deps.resolveAnchorBitmap(deps.anchorRegistry.playerAnchorId(userId))
	)
}

function scheduleFlyBetweenPlayers(
	fromUserId: UserId,
	toUserId: UserId,
	resources: Partial<ResourceHand>,
	deps: AnimationLogDispatcherDeps,
) {
	deps.enqueue(async () => {
		const specs: FlySpec[] = []
		let staggerIndex = 0
		for (const r of RESOURCES) {
			const count = resources[r] ?? 0
			for (let i = 0; i < count; i++) {
				specs.push({
					resource: r,
					from: resolvePlayerFlyTarget(fromUserId, r, deps),
					to: resolvePlayerFlyTarget(toUserId, r, deps),
					startDelayMs: staggerIndex * STAGGER_MS,
				})
				staggerIndex++
			}
		}
		if (specs.length === 0) return
		await deps.spawnFlyBatch(specs)
	})
}

function dispatchLogEntry(entry: GameLogEntry, deps: AnimationLogDispatcherDeps) {
	if (entry.kind === "rolled" && deps.board) {
		const total = entry.dice[0] + entry.dice[1]
		if (total !== 7) {
			const hexIds = deps.board.hexes
				.map((h, id) => (h.number === total ? id : -1))
				.filter(id => id >= 0)
			deps.highlightHexes(hexIds)
		}
		return
	}

	if (entry.kind === "accepted_trade") {
		scheduleFlyBetweenPlayers(entry.fromUserId, entry.toUserId, entry.gave, deps)
		scheduleFlyBetweenPlayers(entry.toUserId, entry.fromUserId, entry.took, deps)
		return
	}

	if (entry.kind === "stole" && entry.resource && entry.victimId) {
		const resource = entry.resource
		const from = deps.resolveAnchorBitmap(deps.anchorRegistry.playerAnchorId(entry.victimId))
		const to = deps.resolveAnchorBitmap(deps.anchorRegistry.playerAnchorId(entry.thiefId))
		const amount = entry.amount ?? 1
		deps.enqueue(async () => {
			const specs: FlySpec[] = []
			for (let i = 0; i < amount; i++) {
				specs.push({
					resource,
					from,
					to,
					startDelayMs: i * STAGGER_MS,
				})
			}
			await deps.spawnFlyBatch(specs)
		})
	}
}

/** Dispatch animation intents for new log entries (batches consecutive hex_produced). */
export function dispatchAnimationLogEntries(
	newEntries: readonly GameLogEntry[],
	deps: AnimationLogDispatcherDeps,
): void {
	for (let i = 0; i < newEntries.length; i++) {
		const entry = newEntries[i]!
		if (entry.kind === "hex_produced") {
			const batch = [entry]
			while (i + 1 < newEntries.length && newEntries[i + 1]?.kind === "hex_produced") {
				i++
				batch.push(newEntries[i] as (typeof batch)[number])
			}
			scheduleProductionBatch(batch, deps)
			continue
		}
		dispatchLogEntry(entry, deps)
	}
}
