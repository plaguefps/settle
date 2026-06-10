import type { ResourceHand } from "@/shared/game/types"
import { RESOURCES } from "@/shared/game/types"

/** Deferred hand counts for the viewer (hold until fly animation completes). */
export type DisplayHandState = {
	/** Hand counts shown in UI (may lag behind server during animations). */
	displayHand: ResourceHand
	/** Pending increments not yet reflected in displayHand. */
	pending: ResourceHand
}

export function createDisplayHand(hand: ResourceHand): DisplayHandState {
	return { displayHand: { ...hand }, pending: emptyHand() }
}

function emptyHand(): ResourceHand {
	return Object.fromEntries(RESOURCES.map(r => [r, 0])) as ResourceHand
}

/** Visible hand = server hand minus resources still flying in. */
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

/** Clamp stale pending counts after server hand decreases mid-animation. */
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

/** True when the visible hand no longer matches the authoritative server hand. */
export function isDisplayHandOutOfSync(state: DisplayHandState, serverHand: ResourceHand): boolean {
	if (hasPendingResources(state.pending)) return true
	return RESOURCES.some(r => (state.displayHand[r] ?? 0) !== (serverHand[r] ?? 0))
}

export type ReconcileDisplayHandOptions = { settleWhenIdle: boolean } | { forceSettle: true }

/** Sync display hand to server; optionally settle when animations are idle or forced. */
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

/** Force display hand to match server (e.g. after animations finish or are cancelled). */
export function settlePendingWithServer(serverHand: ResourceHand): DisplayHandState {
	return { displayHand: { ...serverHand }, pending: emptyHand() }
}

/** Sync display hand when server hand changes (recompute even while animations are pending). */
export function syncDisplayHand(
	state: DisplayHandState,
	serverHand: ResourceHand,
): DisplayHandState {
	const pending = reconcilePending(state.pending, serverHand)
	return { displayHand: computeDisplayHand(serverHand, pending), pending }
}

/** Reserve resources arriving via animation (decrement visible count until fly completes). */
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

/** Apply one deferred resource when its fly animation completes. */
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
