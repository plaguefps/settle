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

/** Sync display hand when server hand changes (recompute even while animations are pending). */
export function syncDisplayHand(
	state: DisplayHandState,
	serverHand: ResourceHand,
): DisplayHandState {
	return { displayHand: computeDisplayHand(serverHand, state.pending), pending: state.pending }
}

/** Reserve resources arriving via animation (decrement visible count until fly completes). */
export function deferIncoming(
	state: DisplayHandState,
	delta: Partial<ResourceHand>,
): DisplayHandState {
	const pending = { ...state.pending }
	const displayHand = { ...state.displayHand }
	for (const r of RESOURCES) {
		const count = delta[r] ?? 0
		if (count <= 0) continue
		pending[r] = (pending[r] ?? 0) + count
		displayHand[r] = Math.max(0, (displayHand[r] ?? 0) - count)
	}
	return { displayHand, pending }
}

/** Apply one deferred resource when its fly animation completes. */
export function commitIncoming(
	state: DisplayHandState,
	resource: keyof ResourceHand,
	amount = 1,
): DisplayHandState {
	const pending = { ...state.pending }
	const displayHand = { ...state.displayHand }
	const left = Math.max(0, (pending[resource] ?? 0) - amount)
	pending[resource] = left
	displayHand[resource] = (displayHand[resource] ?? 0) + amount
	return { displayHand, pending }
}
