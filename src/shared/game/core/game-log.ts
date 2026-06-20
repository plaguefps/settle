import type { GameState } from "@/shared/game/protocol/state/game"
import type { GameLogEntry } from "@/shared/game/protocol/state/log"
import type { UserId } from "@/shared/types/ids"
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
	userId: UserId,
	cardType: DevCardType,
): GameState {
	return appendLog(state, { kind: "activated_dev_card", userId, cardType })
}

/** Broadcast-safe action log: always hides robber steal resources. */
export function redactPublicActionLog(entries: readonly GameLogEntry[]): GameLogEntry[] {
	return entries.map(entry => redactRobberStoleForViewer(entry, null))
}

/** Viewer-specific action log for display (includes robber steals for thief/victim). */
export function projectViewerActionLog(
	entries: readonly GameLogEntry[],
	viewerUserId: string,
): GameLogEntry[] {
	return entries.map(entry => redactRobberStoleForViewer(entry, viewerUserId))
}

/**
 * Picks the freshest viewer log when public (Agent) and private (WS) channels
 * arrive out of order. Prefer the longer log; when equal, prefer private (steal reveals).
 */
/** Log kinds used only for client animations (never shown in Game Log UI). */
const ANIMATION_ONLY_LOG_KINDS = new Set<GameLogEntry["kind"]>(["hex_produced"])

function filterDisplayLog(entries: readonly GameLogEntry[]): GameLogEntry[] {
	return entries.filter(entry => !ANIMATION_ONLY_LOG_KINDS.has(entry.kind))
}

/** Prefer the longer log; on equal length prefer private when `preferPrivateOnTie`. */
function pickLongerLog(
	publicLog: readonly GameLogEntry[],
	privateLog: readonly GameLogEntry[],
	preferPrivateOnTie = false,
): readonly GameLogEntry[] {
	if (privateLog.length === 0) return publicLog
	if (publicLog.length > privateLog.length) return publicLog
	if (privateLog.length > publicLog.length) return privateLog
	return preferPrivateOnTie ? privateLog : publicLog
}

export function selectViewerActionLog(
	publicLog: readonly GameLogEntry[],
	privateLog?: readonly GameLogEntry[] | null,
): GameLogEntry[] {
	const pub = filterDisplayLog(publicLog ?? [])
	const priv = filterDisplayLog(privateLog ?? [])
	return [...pickLongerLog(pub, priv, true)]
}

/** Longest raw log for animation dispatch (keeps hex_produced entries). */
export function selectAnimationActionLog(
	publicLog: readonly GameLogEntry[],
	privateLog?: readonly GameLogEntry[] | null,
): readonly GameLogEntry[] {
	return pickLongerLog(publicLog ?? [], privateLog ?? [])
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
