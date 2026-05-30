import { describe, expect, it } from "bun:test"
import { wildcardResourceCount } from "@/game/state/trade-actions"
import { emptyHand } from "@/game/types"

describe("wildcardResourceCount", () => {
	const base = {
		offerAny: true,
		requestAny: false,
	} as const

	it("uses the fixed offer side when present", () => {
		expect(
			wildcardResourceCount(
				{
					...base,
					offer: { ...emptyHand(), wool: 2 },
					request: { ...emptyHand(), grain: 1 },
				},
				"offer",
			),
		).toBe(2)
	})

	it("falls back to the opposite side when the wild side is empty", () => {
		expect(
			wildcardResourceCount(
				{
					...base,
					offer: emptyHand(),
					request: { ...emptyHand(), grain: 1 },
				},
				"offer",
			),
		).toBe(1)
	})

	it("defaults to one card when both sides are empty", () => {
		expect(
			wildcardResourceCount(
				{
					offerAny: true,
					requestAny: true,
					offer: emptyHand(),
					request: emptyHand(),
				},
				"request",
			),
		).toBe(1)
	})
})
