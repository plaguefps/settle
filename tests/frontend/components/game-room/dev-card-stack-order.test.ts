import type { DevCardType } from "@/shared/game/types"
import { describe, expect } from "bun:test"
import {
	groupDevCardsByType,
	syncDevCardStackOrder,
} from "@/frontend/components/game-room/dev-card-stack-order"
import { test } from "../../../alchemy-test"
import { card } from "../../../helpers/test-ids"

function makeDevCard(id: string, type: DevCardType) {
	return { id: card(id), type, playable: true }
}

describe("syncDevCardStackOrder", () => {
	test("preserves type order when one card of a stack is played", () => {
		const order = syncDevCardStackOrder(
			["knight", "victory_point"],
			[makeDevCard("vp-1", "victory_point"), makeDevCard("knight-2", "knight")],
		)

		expect(order).toEqual(["knight", "victory_point"])
	})

	test("removes a type only after the last card is gone", () => {
		const order = syncDevCardStackOrder(
			["knight", "victory_point"],
			[makeDevCard("vp-1", "victory_point")],
		)

		expect(order).toEqual(["victory_point"])
	})

	test("appends newly acquired types to the end", () => {
		const order = syncDevCardStackOrder(
			["victory_point"],
			[makeDevCard("vp-1", "victory_point"), makeDevCard("knight-1", "knight")],
		)

		expect(order).toEqual(["victory_point", "knight"])
	})
})

describe("groupDevCardsByType", () => {
	test("groups cards using the stable stack order", () => {
		const stacks = groupDevCardsByType(
			[
				makeDevCard("vp-1", "victory_point"),
				makeDevCard("knight-1", "knight"),
				makeDevCard("knight-2", "knight"),
			],
			["knight", "victory_point"],
		)

		expect(stacks.map(stack => stack.type)).toEqual(["knight", "victory_point"])
		expect(stacks[0]?.cards).toHaveLength(2)
	})
})
