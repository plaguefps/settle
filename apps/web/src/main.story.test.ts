import { standardDeck, projectDraw } from "@settle/game-engine"
import { failTheft, TheftIndex, attemptTurn } from "@settle/game-engine"
import { GameRevision, Game, projectSetup, startGame, type SeatCount } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Result, Schema } from "effect"
import { Command, given, message, model, story } from "foldkit/story"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "../../../packages/game-engine/src/deck-fixture"
import { purchaseGame } from "../test/game-fixture"
import { completedSetup } from "../test/game-fixture"
import {
	ShuffleDeck,
	DrawTheft,
	FocusPlacement,
	GenerateBoard,
	RollDice,
	init,
	update,
	type Model,
	localView,
} from "./main"
import { Message } from "./message"
import { sessionPieces } from "./session-view"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

const complete = (seatCount: SeatCount): Model => ({
	...init(board).model,
	session: {
		kind: "playing",
		// Abort the fixture if completed setup cannot start a game.
		game: initializeFixtureDeck(Result.getOrThrow(startGame({ setup: completedSetup(seatCount) }))),
	},
})

describe("Session", () => {
	for (const count of [3, 4] as const)
		it(`hands off ${count} seats atomically`, () => {
			const full = completedSetup(count)
			const setup = { ...full, placements: full.placements.slice(0, -1) }
			const progress = projectSetup(setup).progress

			// Abort the test when the fixture does not reach the required state.
			if (progress.kind !== "road") throw new Error("Expected final road")
			story(
				update,
				given({ ...init(board).model, session: { kind: "placing", setup } }),
				message(
					Message.AttemptedPlacement({
						attempt: {
							kind: "setup",
							attempt: {
								expected: progress.expected,
								seat: progress.seat,
								placement: full.placements.at(-1)!,
							},
						},
					}),
				),
				model(current => {
					if (
						current.session.kind !== "playing" ||
						current.session.game.progress.kind !== "deck-pending"
					)
						// Abort the test when the fixture does not reach the required state.
						throw new Error("Expected pending deck before shuffle")
					// Abort the fixture if completed setup cannot start a game.
					expect(current.session.game).toEqual(Result.getOrThrow(startGame({ setup: full })))
				}),
				Command.resolve(
					FocusPlacement({ selector: "#turn-status" }),
					Message.CompletedPlacementFocus(),
				),
				Command.resolve(
					ShuffleDeck,
					Message.CompletedDeck({
						request: {
							expected: { generation: full.generation, revision: GameRevision.make(0), seat: "A" },
						},
						deck: standardDeck(),
					}),
				),
				Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
				model(current => {
					expect(current.session.kind).toBe("playing")

					// An unexpected session phase must fail the story assertion.
					if (current.session.kind !== "playing") throw new Error("Expected game")
					expect(current.session.game).toEqual(
						// Abort the fixture if completed setup cannot start a game.
						initializeFixtureDeck(Result.getOrThrow(startGame({ setup: full }))),
					)
				}),
			)
			const final = complete(count)
			expect(final.session.kind).toBe("playing")

			// An unexpected session phase must fail the story assertion.
			if (final.session.kind !== "playing") throw new Error("Expected game")
			expect(localView(final.session.game).phase).toEqual({
				kind: "awaiting-roll",
				seat: "A",
			})
			expect(final.session.game.revision).toBe(1)
			expect(final.session.game.buildings).toHaveLength(count * 2)
			expect(final.log).toHaveLength(0)
		})
	it("stores pending before dice, rejects duplicate, resolves production and rotates", () => {
		const ready = complete(3)

		// An unexpected session phase must fail the story assertion.
		if (ready.session.kind !== "playing") throw new Error("Expected game")
		const query = localView(ready.session.game)

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (query.turn.kind !== "awaiting-roll") throw new Error("Expected roll")
		const pending = update(ready, Message.AttemptedTurn({ attempt: query.turn.roll })).model

		if (
			pending.session.kind !== "playing" ||
			pending.session.game.progress.kind !== "running" ||
			pending.session.game.progress.activity.kind !== "roll-pending"
		)
			// Abort the test when the fixture does not reach the required state.
			throw new Error("Expected pending")
		const request = pending.session.game.progress.activity.request
		story(
			update,
			given(ready),
			message(Message.AttemptedTurn({ attempt: query.turn.roll })),
			Command.expectExact(RollDice({ request })),
			message(Message.AttemptedTurn({ attempt: query.turn.roll })),
			Command.resolve(RollDice, Message.CompletedRoll({ request, dice: [1, 1] })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			model(current => {
				expect(current.session.kind).toBe("playing")
				expect(current.log.at(-1)).toContain("1 + 1 = 2")
			}),
			message(
				Message.AttemptedTurn({
					attempt: {
						kind: "end-turn",
						expected: { generation: 0, revision: Schema.decodeSync(GameRevision)(3), seat: "A" },
					},
				}),
			),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			model(current => {
				expect(current.session.kind === "playing" && localView(current.session.game).phase).toEqual(
					{
						kind: "awaiting-roll",
						seat: "B",
					},
				)
			}),
		)
	})
	it("handles failure with a fresh retry and ignores delayed dice after reset", () => {
		const ready = complete(3)

		// An unexpected session phase must fail the story assertion.
		if (ready.session.kind !== "playing") throw new Error("Expected game")
		const turn = localView(ready.session.game).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "awaiting-roll") throw new Error("Expected roll")
		const pending = update(ready, Message.AttemptedTurn({ attempt: turn.roll })).model

		if (
			pending.session.kind !== "playing" ||
			pending.session.game.progress.kind !== "running" ||
			pending.session.game.progress.activity.kind !== "roll-pending"
		)
			// Abort the test when the fixture does not reach the required state.
			throw new Error("Expected pending")
		const request = pending.session.game.progress.activity.request
		story(
			update,
			given(ready),
			message(Message.AttemptedTurn({ attempt: turn.roll })),
			Command.resolve(RollDice, Message.FailedRoll({ request })),
			model(current =>
				expect(current.placementError).toEqual(Option.some("Dice failed. Roll again to retry.")),
			),
			message(Message.ClickedRestart()),
			message(Message.CompletedRoll({ request, dice: [6, 6] })),
			model(current => {
				expect(current.session.kind).toBe("placing")
				expect(current.log).toEqual([])
			}),
		)
	})
	it("reserves new-board tokens, drops out-of-order results and preserves renderer failure", () => {
		const one = { generation: 1, seed: 2026 },
			two = { generation: 2, seed: 2027 }

		story(
			update,
			given(init(board).model),
			message(Message.FailedBoardRendering({ message: "dead renderer" })),
			message(Message.ClickedNewBoard()),
			Command.expectExact(GenerateBoard({ request: one })),
			message(Message.ClickedNewBoard()),
			Command.expectExact(GenerateBoard({ request: one }), GenerateBoard({ request: two })),
			Command.resolve(
				GenerateBoard({ request: one }),
				Message.CompletedGenerateBoard({ request: one, board }),
			),
			model(current => {
				expect(current.pendingBoard).toEqual(Option.some(two))
				expect(current.session.kind === "placing" && current.session.setup.generation).toBe(2)
			}),
			Command.resolve(
				GenerateBoard({ request: two }),
				Message.CompletedGenerateBoard({ request: two, board }),
			),
			message(Message.CompletedGenerateBoard({ request: one, board })),
			model(current => {
				expect(current.pendingBoard).toEqual(Option.none())
				expect(current.session.kind === "placing" && current.session.setup.generation).toBe(2)
				expect(current.renderError).toEqual(Option.some("dead renderer"))
			}),
			message(Message.ClickedRestart()),
			model(current => expect(current.renderError).toEqual(Option.some("dead renderer"))),
		)
	})
})

it("purchases an engine-projected city and rejects stale DOM envelopes without restamping", () => {
	const ready = complete(3)

	// An unexpected session phase must fail the story assertion.
	if (ready.session.kind !== "playing") throw new Error("Expected game")

	const game = Schema.decodeSync(Game)({
		...ready.session.game,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: { kind: "after-roll", dice: [1, 1] }, actionCardUsed: false },
			activity: { kind: "ready", offer: Option.none() },
		},
		seats: Array.map(ready.session.game.seats, seat =>
			seat.id === "A"
				? { ...seat, hand: { lumber: 4, brick: 4, wool: 4, grain: 4, ore: 4 } }
				: seat,
		),
	})

	const query = localView(game)

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (query.turn.kind !== "actions") throw new Error("Expected actions")

	// Abort the fixture if its required build is unavailable.
	const build = Option.getOrThrow(
		Array.findFirst(query.turn.builds, attempt => attempt.target.kind === "city"),
	)

	story(
		update,
		given({
			...ready,
			session: { kind: "playing", game },
			selectedAttempt: Option.some({ kind: "build", attempt: build }),
		}),
		message(Message.AttemptedPlacement({ attempt: { kind: "build", attempt: build } })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		model(current => {
			expect(current.selectedAttempt).toEqual(Option.none())

			// An unexpected session phase must fail the story assertion.
			if (current.session.kind !== "playing") throw new Error("Expected game")
			expect(Array.some(current.session.game.buildings, piece => piece.kind === "city")).toBe(true)
			expect(current.session.game.seats[0]!.hand.ore).toBe(1)
		}),
		message(Message.AttemptedPlacement({ attempt: { kind: "build", attempt: build } })),
		model(current =>
			expect(current.placementError).toEqual(
				Option.some("Action rejected: stale-token. Choose a current legal action."),
			),
		),
	)
})

it("seven pauses without actions or resources", () => {
	const ready = complete(4)

	// An unexpected session phase must fail the story assertion.
	if (ready.session.kind !== "playing") throw new Error("Expected game")
	const query = localView(ready.session.game)

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (query.turn.kind !== "awaiting-roll") throw new Error("Expected roll")
	const request = { expected: { ...query.turn.roll.expected, revision: GameRevision.make(2) } }

	story(
		update,
		given(ready),
		message(Message.AttemptedTurn({ attempt: query.turn.roll })),
		Command.resolve(RollDice, Message.CompletedRoll({ request, dice: [3, 4] })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		model(current => {
			if (current.session.kind !== "playing" || ready.session.kind !== "playing")
				// An unexpected turn phase invalidates the fixture and must fail the test.
				throw new Error("Expected game")
			expect(localView(current.session.game).phase.kind).toBe("moving-robber")
			expect(current.session.game.seats).toEqual(ready.session.game.seats)
			expect(localView(current.session.game).turn.kind).toBe("moving-robber")
		}),
	)
})

for (const kind of ["road", "settlement"] as const) {
	it(`purchases a projected ${kind} through the board boundary`, () => {
		const seek = (game: Game, depth: number): Game => {
			const view = localView(game)

			// An unexpected turn phase invalidates the fixture and must fail the test.
			if (view.turn.kind !== "actions") throw new Error("Expected actions")

			if (Array.some(view.turn.builds, attempt => attempt.target.kind === kind)) return game

			// Abort the test when the fixture does not reach the required state.
			if (depth === 0) throw new Error("No fixture target")

			// Abort the fixture if its required build is unavailable.
			const road = Option.getOrThrow(
				Array.findFirst(view.turn.builds, attempt => attempt.target.kind === "road"),
			)

			const result = attemptTurn({ game, attempt: road })

			// A rejected fixture action must abort the test.
			if (result.kind !== "accepted") throw new Error("Fixture road rejected")

			return seek(result.game, depth - 1)
		}

		const game = seek(purchaseGame(), 5)
		const query = localView(game)

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (query.turn.kind !== "actions") throw new Error("Expected actions")

		// Abort the fixture if its required build is unavailable.
		const build = Option.getOrThrow(
			Array.findFirst(query.turn.builds, attempt => attempt.target.kind === kind),
		)

		const expected = attemptTurn({ game, attempt: build })

		// Abort the test when the fixture does not reach the required state.
		if (expected.kind !== "accepted") throw new Error("Expected build")
		story(
			update,
			given({ ...init(board).model, session: { kind: "playing", game } }),
			message(Message.AttemptedPlacement({ attempt: { kind: "build", attempt: build } })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			model(current => {
				expect(current.session).toEqual({ kind: "playing", game: expected.game })
				expect(current.log.at(-1)).toContain(`bought ${kind}`)
			}),
		)
	})
}

it("delivers doubled city production through the dice command result", () => {
	const source = purchaseGame()

	const game = Schema.decodeSync(Game)({
		...source,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: { kind: "before-roll" }, actionCardUsed: false },
			activity: { kind: "ready", offer: Option.none() },
		},
		buildings: Array.map(source.buildings, (piece, index) =>
			index === 0 ? { ...piece, kind: "city" } : piece,
		),
	})

	const view = localView(game)

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (view.turn.kind !== "awaiting-roll") throw new Error("Expected roll")
	const request = { expected: { ...view.turn.roll.expected, revision: GameRevision.make(2) } }

	story(
		update,
		given({ ...init(board).model, session: { kind: "playing", game } }),
		message(Message.AttemptedTurn({ attempt: view.turn.roll })),
		Command.resolve(RollDice, Message.CompletedRoll({ request, dice: [5, 6] })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		model(current => {
			// An unexpected session phase must fail the story assertion.
			if (current.session.kind !== "playing") throw new Error("Expected game")
			expect(current.session.game.seats[0]!.hand.wool).toBe(game.seats[0]!.hand.wool + 2)
		}),
	)
})

it("drops pending dice and board results after restart and clears busy targets", () => {
	const ready = complete(3)

	// An unexpected session phase must fail the story assertion.
	if (ready.session.kind !== "playing") throw new Error("Expected game")
	const turn = localView(ready.session.game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "awaiting-roll") throw new Error("Expected roll")
	const request = { expected: { ...turn.roll.expected, revision: GameRevision.make(2) } }

	story(
		update,
		given(ready),
		message(Message.AttemptedTurn({ attempt: turn.roll })),
		message(Message.ClickedRestart()),
		Command.resolve(RollDice, Message.CompletedRoll({ request, dice: [6, 6] })),
		model(current => {
			expect(current.session.kind).toBe("placing")
			expect(current.log).toEqual([])
		}),
		message(Message.ClickedNewBoard()),
		model(current => expect(sessionPieces(current).targets).toEqual([])),
		message(Message.AttemptedTurn({ attempt: turn.roll })),
		model(current =>
			expect(current.placementError).toEqual(
				Option.some("Board generation is pending. Wait or restart."),
			),
		),
		message(Message.ClickedRestart()),
		Command.resolve(
			GenerateBoard,
			Message.CompletedGenerateBoard({ request: { generation: 2, seed: 2026 }, board }),
		),
		model(current => {
			expect(current.pendingBoard).toEqual(Option.none())
			expect(current.session.kind === "placing" && current.session.setup.generation).toBe(3)
		}),
	)
})

it("retries failed entropy with a fresh token and ignores the old completion", () => {
	const ready = complete(3)

	// An unexpected session phase must fail the story assertion.
	if (ready.session.kind !== "playing") throw new Error("Expected game")
	const view = localView(ready.session.game)

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (view.turn.kind !== "awaiting-roll") throw new Error("Expected roll")
	const request = { expected: { ...view.turn.roll.expected, revision: GameRevision.make(2) } }

	const retry = {
		kind: "roll" as const,
		expected: { ...request.expected, revision: GameRevision.make(3) },
	}

	const fresh = { expected: { ...request.expected, revision: GameRevision.make(4) } }

	story(
		update,
		given(ready),
		message(Message.AttemptedTurn({ attempt: view.turn.roll })),
		Command.resolve(RollDice, Message.FailedRoll({ request })),
		message(Message.AttemptedTurn({ attempt: retry })),
		message(Message.CompletedRoll({ request, dice: [6, 6] })),
		model(current =>
			expect(
				current.session.kind === "playing" &&
					Option.map(projectDraw({ game: current.session.game }), draw => draw.kind),
			).toEqual(Option.some("roll-pending")),
		),
		Command.resolve(RollDice, Message.CompletedRoll({ request: fresh, dice: [1, 1] })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		model(current =>
			expect(current.session.kind === "playing" && localView(current.session.game).phase.kind).toBe(
				"actions",
			),
		),
	)
})

it("commits pending theft before command and ignores old completion after retry and reset", () => {
	const base = purchaseGame()

	// Missing referenced board geometry must fail the test.
	const robber = Option.getOrThrow(
		Array.findFirst(base.board.hexes, hex =>
			Array.some(base.buildings, b => b.seat === "A" && hex.vertices.includes(b.vertex)),
		),
	).id

	const game = Game.make({
		...base,
		robber,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "choosing-victim", cause: "seven" },
		},
	})

	const choices = localView(game).turn

	// Abort the test when the fixture does not reach the required state.
	if (choices.kind !== "choosing-victim") throw new Error("victims")
	// Abort the fixture if seat A is not an eligible victim.
	const attempt = Option.getOrThrow(Array.findFirst(choices.choices, a => a.victim === "A"))
	const pending = attemptTurn({ game, attempt })

	if (
		pending.kind !== "accepted" ||
		pending.game.progress.kind !== "running" ||
		pending.game.progress.activity.kind !== "theft-pending"
	)
		// Abort the test when the fixture does not reach the required state.
		throw new Error("pending")
	const request = pending.game.progress.activity.request
	const failed = failTheft({ game: pending.game, request })

	// Abort the test when the fixture does not reach the required state.
	if (failed.kind !== "accepted") throw new Error("failed")
	const draw = projectDraw({ game: failed.game })

	if (Option.isNone(draw) || draw.value.kind !== "theft-failed")
		// Abort the test when the fixture does not reach the required state.
		throw new Error("failed draw")
	const recovery = draw.value.recovery

	if (recovery.kind !== "retry")
		// Abort the test when the fixture does not reach the required state.
		throw new Error("retry")
	const retry = attemptTurn({ game: failed.game, attempt: recovery.attempt })

	if (
		retry.kind !== "accepted" ||
		retry.game.progress.kind !== "running" ||
		retry.game.progress.activity.kind !== "theft-pending"
	)
		// Abort the test when the fixture does not reach the required state.
		throw new Error("pending retry")
	const fresh = retry.game.progress.activity.request

	story(
		update,
		given({ ...init(board).model, session: { kind: "playing", game } }),
		message(Message.AttemptedTurn({ attempt })),
		model(current => expect(current.session).toEqual({ kind: "playing", game: pending.game })),
		Command.expectExact(DrawTheft({ request }), FocusPlacement({ selector: "#turn-status" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		Command.resolve(DrawTheft, Message.FailedTheft({ request })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		message(Message.AttemptedTurn({ attempt: recovery.attempt })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		message(Message.CompletedTheft({ request, cardIndex: TheftIndex.make(0) })),
		model(current => expect(current.session).toEqual({ kind: "playing", game: retry.game })),
		message(Message.ClickedRestart()),
		Command.resolve(
			DrawTheft,
			Message.CompletedTheft({ request: fresh, cardIndex: TheftIndex.make(0) }),
		),
		model(current => {
			expect(current.session.kind).toBe("placing")
			expect(current.log).toEqual([])
		}),
	)
})

it("ignores stale discard edits and clears the accepted actor draft", () => {
	const base = purchaseGame()

	const game = Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "C", timing: { kind: "after-roll", dice: [3, 4] }, actionCardUsed: false },
			activity: { kind: "discarding", queue: { actor: "A", remaining: [] } },
		},
	})

	const turn = localView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "discarding") throw new Error("discard")
	const expected = turn.expected
	const draft = { expected, fields: { brick: "5", lumber: "5", wool: "2", grain: "0", ore: "0" } }

	story(
		update,
		given({ ...init(board).model, session: { kind: "playing", game } }),
		message(
			Message.EditedDiscard({
				expected: { ...expected, seat: "B" },
				resource: "brick",
				value: "3",
			}),
		),
		model(current => expect(Option.isNone(current.discardDraft)).toBe(true)),
		message(Message.EditedDiscard({ expected, resource: "brick", value: "5" })),
		// A missing discard editor must fail this story assertion.
		model(current => expect(Option.getOrThrow(current.discardDraft).fields.brick).toBe("5")),
		message(Message.SubmittedDiscard({ draft })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		message(Message.EditedDiscard({ expected, resource: "brick", value: "4" })),
		model(current => {
			expect(Option.isNone(current.discardDraft)).toBe(true)
			expect(current.session.kind === "playing" && localView(current.session.game).phase.kind).toBe(
				"moving-robber",
			)
		}),
	)
})

it("keeps captured maritime identity, bounded logs and renderer errors across resets", () => {
	const game = purchaseGame()
	const turn = localView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "actions") throw new Error("Expected actions")
	// Abort the test if the fixture has no required candidate.
	const attempt = Option.getOrThrow(Array.head(turn.maritime))

	const initial: Model = {
		...init(board).model,
		session: { kind: "playing", game },
		log: Array.makeBy(10, i => String(i)),
		renderError: Option.some("renderer unavailable"),
	}

	story(
		update,
		given(initial),
		message(Message.SelectedMaritime({ attempt: Option.some(attempt) })),
		model(current => expect(current.selectedMaritime).toEqual(Option.some(attempt))),
		message(Message.AttemptedTurn({ attempt })),
		Command.expectExact(FocusPlacement({ selector: "#maritime-pair" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		model(current => {
			expect(current.selectedMaritime).toEqual(Option.none())
			expect(current.log).toHaveLength(10)
		}),
		message(Message.SelectedMaritime({ attempt: Option.some(attempt) })),
		model(current => expect(current.selectedMaritime).toEqual(Option.none())),
		message(Message.AttemptedTurn({ attempt })),
		model(current => {
			expect(current.placementError).toEqual(
				Option.some("Action rejected: stale-token. Choose a current legal action."),
			)
			expect(current.log).toHaveLength(10)
		}),
	)

	for (const reset of [Message.ClickedRestart(), Message.SelectedSeatCount({ seatCount: 4 })])
		story(
			update,
			given({ ...initial, selectedMaritime: Option.some(attempt) }),
			message(reset),
			model(current => {
				expect(current.selectedMaritime).toEqual(Option.none())
				expect(current.renderError).toEqual(initial.renderError)
			}),
		)
	const request = { generation: 1, seed: 2026 }

	story(
		update,
		given({ ...initial, selectedMaritime: Option.some(attempt) }),
		message(Message.ClickedNewBoard()),
		Command.expectExact(GenerateBoard({ request })),
		message(Message.SelectedMaritime({ attempt: Option.some(attempt) })),
		message(Message.AttemptedTurn({ attempt })),
		model(current => {
			expect(current.selectedMaritime).toEqual(Option.none())
			expect(current.session.kind).toBe("placing")
		}),
		Command.resolve(GenerateBoard, Message.FailedGenerateBoard({ request })),
	)
})

it("keeps edits tied to captured participant context and drops them across transitions and resets", () => {
	const game = purchaseGame()
	const expected = { generation: game.generation, revision: game.revision, seat: "A" as const }
	const context = { kind: "proposal" as const, expected, to: "B" as const }
	const other = { ...context, to: "C" as const }
	const fields = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }
	const draft = { context, give: { ...fields, brick: "1" }, receive: { ...fields, ore: "1" } }

	const initial: Model = {
		...init(board).model,
		session: { kind: "playing", game },
		renderError: Option.some("renderer unavailable"),
	}

	story(
		update,
		given(initial),
		message(Message.OpenedTrade({ context })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		message(Message.EditedTrade({ context, side: "give", resource: "brick", value: "1" })),
		message(Message.OpenedTrade({ context: other })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		message(Message.EditedTrade({ context, side: "give", resource: "brick", value: "9" })),
		message(Message.SubmittedTrade({ draft })),
		model(current => {
			// A missing trade editor must fail this story assertion.
			expect(Option.getOrThrow(current.tradeDraft).give).toEqual(fields)
			expect(current.log).toEqual([])
		}),
		message(Message.OpenedTrade({ context })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		message(Message.SubmittedTrade({ draft })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		model(current => {
			expect(current.tradeDraft).toEqual(Option.none())
			expect(current.log.at(-1)).toContain("No cards moved")
		}),
		message(Message.EditedTrade({ context, side: "give", resource: "brick", value: "9" })),
		message(Message.SubmittedTrade({ draft })),
		model(current => {
			expect(current.tradeDraft).toEqual(Option.none())
			expect(current.log).toHaveLength(1)
		}),
		message(Message.ClickedRestart()),
		message(Message.SubmittedTrade({ draft })),
		model(current => {
			expect(current.session.kind).toBe("placing")
			expect(current.renderError).toEqual(initial.renderError)
		}),
	)

	for (const reset of [Message.ClickedRestart(), Message.SelectedSeatCount({ seatCount: 4 })])
		story(
			update,
			given({ ...initial, tradeDraft: Option.some(draft) }),
			message(reset),
			model(current => expect(current.tradeDraft).toEqual(Option.none())),
		)

	story(
		update,
		given({ ...initial, tradeDraft: Option.some(draft) }),
		message(Message.ClickedNewBoard()),
		message(Message.OpenedTrade({ context })),
		message(Message.EditedTrade({ context, side: "give", resource: "brick", value: "9" })),
		message(Message.SubmittedTrade({ draft })),
		model(current => expect(current.tradeDraft).toEqual(Option.none())),
		Command.resolve(
			GenerateBoard,
			Message.CompletedGenerateBoard({ request: { generation: 1, seed: 2026 }, board }),
		),
		model(current => expect(current.session.kind).toBe("placing")),
	)
})

it("stores deck failure, retries freshly and rejects delayed completion after every reset route", () => {
	// Abort the fixture if completed setup cannot start a game.
	const pending = Result.getOrThrow(startGame({ setup: completedSetup(3) }))

	// Abort the test when the fixture does not reach the required state.
	if (pending.progress.kind !== "deck-pending") throw new Error("Expected pending deck")
	const request = pending.progress.request
	const ready: Model = { ...init(board).model, session: { kind: "playing", game: pending } }
	const failed = update(ready, Message.FailedDeck({ request })).model

	// An unexpected session phase must fail the story assertion.
	if (failed.session.kind !== "playing") throw new Error("Expected failed deck")
	const draw = projectDraw({ game: failed.session.game })

	// An unexpected draw state invalidates the fixture and must fail the test.
	if (Option.isNone(draw) || draw.value.kind !== "deck-failed")
		throw new Error("Expected failure recovery")
	// A missing retry must fail this recovery assertion.
	const attempt = Option.getOrThrow(draw.value.retry)
	const retry = update(failed, Message.AttemptedTurn({ attempt })).model

	if (retry.session.kind !== "playing" || retry.session.game.progress.kind !== "deck-pending")
		// Abort the test when the fixture does not reach the required state.
		throw new Error("Expected retry request")
	const fresh = retry.session.game.progress.request
	expect(fresh).not.toEqual(request)
	story(
		update,
		given(failed),
		message(Message.AttemptedTurn({ attempt })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		Command.expectExact(ShuffleDeck({ request: fresh })),
		message(Message.CompletedDeck({ request, deck: standardDeck() })),
		model(current => expect(current).toEqual(retry)),
		Command.resolve(ShuffleDeck, Message.CompletedDeck({ request: fresh, deck: standardDeck() })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		model(current => {
			expect(current.session.kind === "playing" && current.session.game.progress.kind).toBe(
				"running",
			)
		}),
	)

	for (const reset of [
		Message.ClickedRestart(),
		Message.SelectedSeatCount({ seatCount: 4 }),
		Message.ClickedNewBoard(),
	]) {
		const resetModel = update(ready, reset).model
		expect(
			update(resetModel, Message.CompletedDeck({ request, deck: standardDeck() })).model,
		).toEqual(resetModel)
		expect(update(resetModel, Message.FailedDeck({ request })).model).toEqual(resetModel)
	}
})
