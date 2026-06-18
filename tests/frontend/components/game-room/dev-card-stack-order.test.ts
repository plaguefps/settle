import type { DevCardType } from "@/shared/game/types"
import { describe, expect, test } from "bun:test"
import {
	groupDevCardsByType,
	syncDevCardStackOrder,
} from "@/frontend/components/game-room/dev-card-stack-order"
import { asDevCardId } from "@/shared/types/ids"

function card(id: string, type: DevCardType) {
	return { id: asDevCardId(id), type, playable: true }
}

describe("syncDevCardStackOrder", () => {
	test("preserves type order when one card of a stack is played", () => {
		const order = syncDevCardStackOrder(
			["knight", "victory_point"],
			[card("vp-1", "victory_point"), card("knight-2", "knight")],
		)

		expect(order).toEqual(["knight", "victory_point"])
	})

	test("removes a type only after the last card is gone", () => {
		const order = syncDevCardStackOrder(
			["knight", "victory_point"],
			[card("vp-1", "victory_point")],
		)

		expect(order).toEqual(["victory_point"])
	})

	test("appends newly acquired types to the end", () => {
		const order = syncDevCardStackOrder(
			["victory_point"],
			[card("vp-1", "victory_point"), card("knight-1", "knight")],
		)

		expect(order).toEqual(["victory_point", "knight"])
	})
})

describe("groupDevCardsByType", () => {
	test("groups cards using the stable stack order", () => {
		const stacks = groupDevCardsByType(
			[card("vp-1", "victory_point"), card("knight-1", "knight"), card("knight-2", "knight")],
			["knight", "victory_point"],
		)

		expect(stacks.map(stack => stack.type)).toEqual(["knight", "victory_point"])
		expect(stacks[0]?.cards).toHaveLength(2)
	})
})
