import type { SoundId } from "@/shared/lib/game-sound-assets"
import type { UserId } from "@/shared/types/ids"

export type StateSoundSnapshot = {
	currentPlayerId: UserId | null
	longestRoadPlayerId: UserId | null
	largestArmyPlayerId: UserId | null
}

export type StateSoundPublicFields = StateSoundSnapshot

export function emptyStateSoundSnapshot(): StateSoundSnapshot {
	return {
		currentPlayerId: null,
		longestRoadPlayerId: null,
		largestArmyPlayerId: null,
	}
}

export function stateSoundSnapshotFrom(publicState: StateSoundPublicFields): StateSoundSnapshot {
	return {
		currentPlayerId: publicState.currentPlayerId,
		longestRoadPlayerId: publicState.longestRoadPlayerId,
		largestArmyPlayerId: publicState.largestArmyPlayerId,
	}
}

/** Re-baseline state-sound cursor after action-log shrink (reconnect / new game). */
export function rebaselineStateSoundOnLogShrink(
	publicState: StateSoundPublicFields | null,
): StateSoundSnapshot {
	return publicState ? stateSoundSnapshotFrom(publicState) : emptyStateSoundSnapshot()
}

/** Viewer-specific and bonus sounds driven by public-state transitions. */
export function collectStateSoundIntents(
	previous: StateSoundSnapshot | null,
	next: StateSoundSnapshot,
	viewerUserId: UserId,
): SoundId[] {
	if (!previous) return []

	const intents: SoundId[] = []

	if (
		next.currentPlayerId &&
		next.currentPlayerId !== previous.currentPlayerId &&
		next.currentPlayerId === viewerUserId
	) {
		intents.push("your_turn")
	}

	if (next.longestRoadPlayerId && next.longestRoadPlayerId !== previous.longestRoadPlayerId) {
		intents.push("bonus_earned")
	}

	if (next.largestArmyPlayerId && next.largestArmyPlayerId !== previous.largestArmyPlayerId) {
		intents.push("bonus_earned")
	}

	return intents
}
