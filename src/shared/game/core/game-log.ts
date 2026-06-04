import type { GameState } from "@/shared/game/protocol/state/game"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import { RESOURCES, type DevCardType, type Resource } from "@/shared/game/types"

/** Converts to resource record. */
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

/** Append log. */
export function appendLog(state: GameState, entry: GameLogEntry): GameState {
	return {
		...state,
		actionLog: [...state.actionLog, entry as GameState["actionLog"][number]],
	}
}

/** Append turn separator. */
export function appendTurnSeparator(state: GameState): GameState {
	return appendLog(state, { kind: "turn_separator" })
}

/** Append activated dev card. */
export function appendActivatedDevCard(
	state: GameState,
	userId: string,
	cardType: DevCardType,
): GameState {
	return appendLog(state, { kind: "activated_dev_card", userId, cardType })
}

/** Hide stolen resource from players who were not the thief or victim. */
export function redactActionLogForViewer(
	entries: GameLogEntry[],
	viewerUserId: string | null | undefined,
): GameLogEntry[] {
	return entries.map(entry => redactRobberStoleForViewer(entry, viewerUserId))
}

function redactRobberStoleForViewer(
	entry: GameLogEntry,
	viewerUserId: string | null | undefined,
): GameLogEntry {
	if (entry.kind !== "stole" || entry.source !== "robber") return entry
	if (viewerUserId && (entry.thiefId === viewerUserId || entry.victimId === viewerUserId)) {
		return entry
	}
	const { resource: _hidden, ...rest } = entry
	return rest
}

/** Formats resource list. */
export function formatResourceList(resources: Partial<Record<Resource, number>>): string {
	const parts: string[] = []
	for (const [resource, count] of Object.entries(resources)) {
		if (count && count > 0) {
			parts.push(`${count} ${resource}`)
		}
	}
	return parts.length > 0 ? parts.join(", ") : "nothing"
}
