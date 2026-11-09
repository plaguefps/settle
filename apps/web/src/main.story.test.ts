import { Board, createBaseBoard } from "@settle/game-model"
import { Effect, Schema } from "effect"
import { Command, given, message, model, story } from "foldkit/story"
import { describe, expect, it } from "vite-plus/test"
import { GenerateBoard, Message, type Model, init, update } from "./main"

const boards = await Effect.runPromise(
	Effect.all({
		initial: createBaseBoard({ seed: 2025 }),
		next: createBaseBoard({ seed: 2026 }),
		following: createBaseBoard({ seed: 2027 }),
		maximum: createBaseBoard({ seed: 0xffffffff }),
		zero: createBaseBoard({ seed: 0 }),
	}),
)

const initial: Model = init(boards.initial).model

describe("island controls", () => {
	it("executes board generation and reports the generated board", () =>
		Effect.runPromise(
			GenerateBoard({ seed: 2026 }).effect.pipe(
				Effect.map(message =>
					expect(message).toEqual(Message.CompletedGenerateBoard({ board: boards.next })),
				),
			),
		))

	it("starts with a valid generated base board and a quiet topology overlay", () => {
		expect(initial.board.seed).toBe(2025)
		expect(initial.board).toEqual(boards.initial)
		expect(initial.isTopologyVisible).toBe(false)
		expect(Schema.decodeSync(Board)(initial.board)).toEqual(initial.board)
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
			Command.expectExact(GenerateBoard({ seed: 2026 })),
			model(current => {
				expect(current.board).toEqual(boards.initial)
			}),
			Command.resolve(GenerateBoard, Message.CompletedGenerateBoard({ board: boards.next })),
			model(current => {
				expect(current.board).toEqual(boards.next)
				expect(current.board.hexes).not.toEqual(initial.board.hexes)
				expect(current.isTopologyVisible).toBe(true)
				expect(current.board.vertices).toHaveLength(54)
				expect(current.board.edges).toHaveLength(72)
			}),
			message(Message.ClickedNewBoard()),
			Command.resolve(GenerateBoard, Message.CompletedGenerateBoard({ board: boards.following })),
			message(Message.ToggledTopology({ isChecked: false })),
			model(current => {
				expect(current.board).toEqual(boards.following)
				expect(current.isTopologyVisible).toBe(false)
			}),
			Command.expectNone(),
		)
	})

	it("wraps the maximum seed to zero and produces a valid board", () => {
		story(
			update,
			given(init(boards.maximum).model),
			message(Message.ClickedNewBoard()),
			Command.expectExact(GenerateBoard({ seed: 0 })),
			Command.resolve(GenerateBoard, Message.CompletedGenerateBoard({ board: boards.zero })),
			model(current => {
				expect(current.board).toEqual(boards.zero)
			}),
			Command.expectNone(),
		)
	})
})
