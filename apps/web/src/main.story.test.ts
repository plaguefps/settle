import { Board, createBaseBoard } from "@settle/game-model"
import { Effect, Schema } from "effect"
import { Command, given, message, model, story } from "foldkit/story"
import { describe, expect, it } from "vite-plus/test"
import { Message, type Model, init, update } from "./main"

const initial: Model = init().model

describe("island controls", () => {
	it("starts with a valid generated base board and a quiet topology overlay", () => {
		expect(initial.board.seed).toBe(2025)
		expect(initial.board).toEqual(createBaseBoard({ seed: 2025 }))
		expect(initial.isTopologyVisible).toBe(false)
		expect(Effect.runSync(Schema.decodeEffect(Board)(initial.board))).toEqual(initial.board)
	})

	it("shows topology, generates consecutive boards, and hides topology without changing the board", () => {
		story(
			update,
			given(initial),
			message(Message.ToggledTopology({ isChecked: true })),
			model(current => {
				expect(current.isTopologyVisible).toBe(true)
				expect(current.board).toEqual(initial.board)
			}),
			message(Message.ClickedNewBoard()),
			model(current => {
				expect(current.board.seed).toBe(2026)
				expect(current.board).toEqual(createBaseBoard({ seed: 2026 }))
				expect(current.board.hexes).not.toEqual(initial.board.hexes)
				expect(current.isTopologyVisible).toBe(true)
				expect(current.board.vertices).toHaveLength(54)
				expect(current.board.edges).toHaveLength(72)
			}),
			message(Message.ClickedNewBoard()),
			message(Message.ToggledTopology({ isChecked: false })),
			model(current => {
				expect(current.board.seed).toBe(2027)
				expect(current.board).toEqual(createBaseBoard({ seed: 2027 }))
				expect(current.isTopologyVisible).toBe(false)
			}),
			Command.expectNone(),
		)
	})

	it("wraps the maximum seed to zero and produces a valid board", () => {
		story(
			update,
			given({ board: createBaseBoard({ seed: 0xffffffff }), isTopologyVisible: false }),
			message(Message.ClickedNewBoard()),
			model(current => {
				expect(current.board.seed).toBe(0)
				expect(current.board).toEqual(createBaseBoard({ seed: 0 }))
			}),
			Command.expectNone(),
		)
	})
})
