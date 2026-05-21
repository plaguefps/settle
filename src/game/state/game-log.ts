import type { GameLogEntry } from "../protocol/messages"
import type { GameState } from "./types"
import { RESOURCES, type Resource } from "../types"

export type { GameLogEntry }

export function toResourceRecord(
	resources: Partial<Record<Resource, number>>,
): Record<Resource, number> {
	const out = {} as Record<Resource, number>
	for (const r of RESOURCES) {
		const count = resources[r]
		if (count && count > 0) out[r] = count
	}
	return out
}

export function appendLog(state: GameState, entry: GameLogEntry): GameState {
	return {
		...state,
		actionLog: [...state.actionLog, entry],
	}
}

export function appendTurnSeparator(state: GameState): GameState {
	return appendLog(state, { kind: "turn_separator" })
}

export function formatResourceList(resources: Partial<Record<Resource, number>>): string {
	const parts: string[] = []
	for (const [resource, count] of Object.entries(resources)) {
		if (count && count > 0) {
			parts.push(`${count} ${resource}`)
		}
	}
	return parts.length > 0 ? parts.join(", ") : "nothing"
}
