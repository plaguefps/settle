import { describe, expect, test } from "bun:test"
import {
	collectStateSoundIntents,
	emptyStateSoundSnapshot,
	rebaselineStateSoundOnLogShrink,
	stateSoundSnapshotFrom,
} from "@/frontend/audio/state-sound-dispatcher"
import { asUserId } from "../../helpers/test-ids"

describe("collectStateSoundIntents", () => {
	const viewer = asUserId("viewer-1")
	const other = asUserId("other-1")

	test("skips sounds on first snapshot", () => {
		expect(
			collectStateSoundIntents(
				null,
				{
					currentPlayerId: viewer,
					longestRoadPlayerId: viewer,
					largestArmyPlayerId: viewer,
				},
				viewer,
			),
		).toEqual([])
	})

	test("plays your_turn only for the viewer", () => {
		const previous = {
			currentPlayerId: other,
			longestRoadPlayerId: null,
			largestArmyPlayerId: null,
		}
		const next = {
			currentPlayerId: viewer,
			longestRoadPlayerId: null,
			largestArmyPlayerId: null,
		}

		expect(collectStateSoundIntents(previous, next, viewer)).toEqual(["your_turn"])
		expect(collectStateSoundIntents(previous, next, other)).toEqual([])
	})

	test("plays bonus_earned when longest road or largest army changes", () => {
		const previous = {
			currentPlayerId: null,
			longestRoadPlayerId: null,
			largestArmyPlayerId: null,
		}
		const next = {
			currentPlayerId: null,
			longestRoadPlayerId: other,
			largestArmyPlayerId: viewer,
		}

		expect(collectStateSoundIntents(previous, next, viewer)).toEqual([
			"bonus_earned",
			"bonus_earned",
		])
	})
})

describe("rebaselineStateSoundOnLogShrink", () => {
	test("captures the current public snapshot", () => {
		const publicState = {
			currentPlayerId: asUserId("viewer-1"),
			longestRoadPlayerId: asUserId("other-1"),
			largestArmyPlayerId: null,
		}

		expect(rebaselineStateSoundOnLogShrink(publicState)).toEqual(
			stateSoundSnapshotFrom(publicState),
		)
	})

	test("returns an empty snapshot when public state is missing", () => {
		expect(rebaselineStateSoundOnLogShrink(null)).toEqual(emptyStateSoundSnapshot())
	})

	test("does not fire your_turn when compared against itself after rebaseline", () => {
		const snapshot = rebaselineStateSoundOnLogShrink({
			currentPlayerId: asUserId("viewer-1"),
			longestRoadPlayerId: null,
			largestArmyPlayerId: null,
		})

		expect(collectStateSoundIntents(snapshot, snapshot, asUserId("viewer-1"))).toEqual([])
	})
})
