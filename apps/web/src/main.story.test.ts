import { projectSetup } from "@settle/game-engine"
import { Board, createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Schema } from "effect"
import { Command, given, message, model, story } from "foldkit/story"
import { describe, expect, it } from "vite-plus/test"
import { AnimationId } from "./board-renderer"
import { FocusPlacement, GenerateBoard, Message, type Model, init, update } from "./main"
import { placementChoices } from "./setup-view"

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
		expect(initial.setup.board.seed).toBe(2025)
		expect(initial.setup.board).toEqual(boards.initial)
		expect(initial.isTopologyVisible).toBe(false)
		expect(Schema.decodeSync(Board)(initial.setup.board)).toEqual(initial.setup.board)
	})

	it("shows topology, generates consecutive boards, and hides topology without changing the board", () => {
		story(
			update,
			given(initial),
			message(Message.ToggledTopology({ isChecked: true })),
			model(current => {
				expect(current.isTopologyVisible).toBe(true)
				expect(current.setup.board).toEqual(initial.setup.board)
			}),
			message(Message.ClickedNewBoard()),
			Command.expectExact(GenerateBoard({ seed: 2026 })),
			model(current => {
				expect(current.setup.board).toEqual(boards.initial)
			}),
			Command.resolve(GenerateBoard, Message.CompletedGenerateBoard({ board: boards.next })),
			model(current => {
				expect(current.setup.board).toEqual(boards.next)
				expect(current.setup.board.hexes).not.toEqual(initial.setup.board.hexes)
				expect(current.isTopologyVisible).toBe(true)
				expect(current.setup.board.vertices).toHaveLength(54)
				expect(current.setup.board.edges).toHaveLength(72)
			}),
			message(Message.ClickedNewBoard()),
			Command.resolve(GenerateBoard, Message.CompletedGenerateBoard({ board: boards.following })),
			message(Message.ToggledTopology({ isChecked: false })),
			model(current => {
				expect(current.setup.board).toEqual(boards.following)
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
				expect(current.setup.board).toEqual(boards.zero)
			}),
			Command.expectNone(),
		)
	})
})

it("accepts captured attempts once, resets atomically, and refuses generation exhaustion", () => {
	const attempt = {
		expected: { generation: 0, step: 0 },
		seat: "A" as const,
		placement: { kind: "settlement" as const, vertex: boards.initial.vertices[0]!.id },
	}

	story(
		update,
		given(initial),
		message(Message.AttemptedPlacement({ attempt })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		model(current => {
			expect(current.setup.placements).toEqual([attempt.placement])
		}),
		message(Message.AttemptedPlacement({ attempt })),
		model(current => {
			expect(current.setup.placements).toEqual([attempt.placement])
			expect(current.placementError).toEqual(
				Option.some("The board has moved on. Choose a target for the current placement."),
			)
		}),
		message(Message.FinishedBoardAnimation({ generation: 0, id: AnimationId.make("absent") })),
		model(current => {
			expect(current.setup.placements).toHaveLength(1)
		}),
		message(Message.CompletedGenerateBoard({ board: boards.initial })),
		model(current => {
			expect(current.setup.generation).toBe(1)
			expect(current.setup.placements).toEqual([])
			expect(current.animationRequests).toEqual([])
		}),
		message(Message.AttemptedPlacement({ attempt })),
		model(current => {
			expect(current.setup.placements).toEqual([])
		}),
		Command.expectNone(),
	)

	const maximum = {
		...initial,
		setup: { ...initial.setup, generation: Number.MAX_SAFE_INTEGER, seatCount: 4 as const },
	}

	story(
		update,
		given(maximum),
		message(Message.CompletedGenerateBoard({ board: boards.next })),
		model(current => {
			expect(current.setup).toBe(maximum.setup)
			expect(Option.isSome(current.placementError)).toBe(true)
		}),
		Command.expectNone(),
	)
})

for (const reset of [
	Message.ClickedRestart(),
	Message.SelectedSeatCount({ seatCount: 4 }),
	Message.CompletedGenerateBoard({ board: boards.next }),
]) {
	it(`clears selection and retained presentation on ${reset._tag}, rejecting queued attempts`, () => {
		const attempt = Option.getOrThrow(
			Array.head(
				placementChoices({ board: initial.setup.board, setup: projectSetup(initial.setup) }),
			),
		).attempt

		story(
			update,
			given({
				...initial,
				animationRequests: [
					{ id: AnimationId.make("pending"), kind: "HighlightTiles" as const, hexes: [] },
				],
				renderError: Option.some("failed"),
				placementError: Option.some("old"),
			}),
			message(Message.SelectedTarget({ attempt: Option.some(attempt) })),
			message(reset),
			model(current => {
				expect(current.setup.generation).toBe(1)
				expect(current.setup.placements).toEqual([])
				expect(current.setup.board).toEqual(
					reset._tag === "CompletedGenerateBoard" ? boards.next : boards.initial,
				)
				expect(current.setup.seatCount).toBe(reset._tag === "SelectedSeatCount" ? 4 : 3)
				expect(current.selectedAttempt).toEqual(Option.none())
				expect(current.animationRequests).toEqual([])
				expect(current.placementError).toEqual(Option.none())
				expect(current.renderError).toEqual(Option.some("failed"))
			}),
			message(Message.SelectedTarget({ attempt: Option.some(attempt) })),
			message(Message.AttemptedPlacement({ attempt })),
			model(current => {
				expect(current.setup.placements).toEqual([])
				expect(current.placementError).toEqual(
					Option.some("The board has moved on. Choose a target for the current placement."),
				)
			}),
			Command.expectNone(),
		)

		const maximum = { ...initial, setup: { ...initial.setup, generation: Number.MAX_SAFE_INTEGER } }

		story(
			update,
			given(maximum),
			message(reset),
			model(current => {
				expect(current.setup).toBe(maximum.setup)
				expect(Option.isSome(current.placementError)).toBe(true)
			}),
			Command.expectNone(),
		)
	})
}
