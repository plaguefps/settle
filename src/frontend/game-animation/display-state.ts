import type { ResourceHand } from "@/shared/game/types"
import { RESOURCES } from "@/shared/game/types"

export type DisplayHandState = {
	displayHand: ResourceHand
	pending: ResourceHand
}

export function createDisplayHand(hand: ResourceHand): DisplayHandState {
	return { displayHand: { ...hand }, pending: emptyHand() }
}

function emptyHand(): ResourceHand {
	return Object.fromEntries(RESOURCES.map(r => [r, 0])) as ResourceHand
}

export function computeDisplayHand(serverHand: ResourceHand, pending: ResourceHand): ResourceHand {
	const displayHand = { ...serverHand }
	for (const r of RESOURCES) {
		const deferred = pending[r] ?? 0
		if (deferred > 0) {
			displayHand[r] = Math.max(0, (displayHand[r] ?? 0) - deferred)
		}
	}
	return displayHand
}

export function reconcilePending(pending: ResourceHand, serverHand: ResourceHand): ResourceHand {
	const next = { ...pending }
	for (const r of RESOURCES) {
		const deferred = next[r] ?? 0
		if (deferred <= 0) continue
		next[r] = Math.min(deferred, serverHand[r] ?? 0)
	}
	return next
}

export function hasPendingResources(pending: ResourceHand): boolean {
	return RESOURCES.some(r => (pending[r] ?? 0) > 0)
}

export function isDisplayHandOutOfSync(state: DisplayHandState, serverHand: ResourceHand): boolean {
	if (hasPendingResources(state.pending)) return true
	return RESOURCES.some(r => (state.displayHand[r] ?? 0) !== (serverHand[r] ?? 0))
}

export type ReconcileDisplayHandOptions = { settleWhenIdle: boolean } | { forceSettle: true }

export function reconcileDisplayHand(
	prev: DisplayHandState | null,
	serverHand: ResourceHand,
	options: ReconcileDisplayHandOptions,
): DisplayHandState {
	if ("forceSettle" in options) return settlePendingWithServer(serverHand)
	const synced = !prev ? createDisplayHand(serverHand) : syncDisplayHand(prev, serverHand)
	if (options.settleWhenIdle && isDisplayHandOutOfSync(synced, serverHand)) {
		return settlePendingWithServer(serverHand)
	}
	return synced
}

export function settlePendingWithServer(serverHand: ResourceHand): DisplayHandState {
	return { displayHand: { ...serverHand }, pending: emptyHand() }
}

export function syncDisplayHand(
	state: DisplayHandState,
	serverHand: ResourceHand,
): DisplayHandState {
	const pending = reconcilePending(state.pending, serverHand)
	return { displayHand: computeDisplayHand(serverHand, pending), pending }
}

export function deferIncoming(
	state: DisplayHandState,
	serverHand: ResourceHand,
	delta: Partial<ResourceHand>,
): DisplayHandState {
	const pending = reconcilePending({ ...state.pending }, serverHand)
	for (const r of RESOURCES) {
		const count = delta[r] ?? 0
		if (count <= 0) continue
		pending[r] = (pending[r] ?? 0) + count
	}
	return { displayHand: computeDisplayHand(serverHand, pending), pending }
}

export function commitIncoming(
	state: DisplayHandState,
	serverHand: ResourceHand,
	resource: keyof ResourceHand,
	amount = 1,
): DisplayHandState {
	const pending = { ...state.pending }
	pending[resource] = Math.max(0, (pending[resource] ?? 0) - amount)
	return { displayHand: computeDisplayHand(serverHand, pending), pending }
}
