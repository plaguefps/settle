import type { View } from "@settle/protocol"
import { attemptTurn, createSetup, projectFor, projectSetup, type Game } from "@settle/game-engine"
import { Array, Option } from "effect"
import { Command, given, message, model, story } from "foldkit/story"
import { describe, expect, it } from "vite-plus/test"
import { developmentGame } from "../test/development-fixture"
import { purchaseGame } from "../test/game-fixture"
import { discardGame } from "../test/online-fixture"
import { fakeRoom } from "../test/online-room"
import { developmentAttempts } from "./development-view"
import { Message } from "./message"
import { AwaitReply, FocusOnline, SendFrame, type OnlineModel } from "./online"

const playing = (game: Game) => ({ kind: "playing", game }) as const

/** The room answers frame `id` before the reply timer, which fires afterwards and is ignored. */
const answered = (id: number) => [
	Command.resolve(SendFrame, Message.SentFrame({ id })),
	Command.resolve(AwaitReply, Message.TimedOutReply({ id })),
]

const nothingSent = model((current: OnlineModel) => expect(current.pending).toEqual(Option.none()))

describe("online drafts", () => {
	it("ignores discard edits for another token and drops the draft once the room takes the discard", () => {
		const room = fakeRoom(playing(discardGame()))
		const tab = room.tab("B")
		const turn = projectFor({ game: discardGame(), viewer: "B" }).turn

		// The fixture owes seat B's discard first.
		if (turn.kind !== "discarding") throw new Error("Expected seat B to discard")
		const expected = turn.expected

		const draft = {
			expected,
			fields: { lumber: "2", wool: "2", grain: "1", brick: "0", ore: "0" },
		}

		story(
			room.update,
			given(tab),
			message(
				Message.EditedDiscard({
					expected: { ...expected, seat: "C" },
					resource: "brick",
					value: "3",
				}),
			),
			model(current => expect(current.discardDraft).toEqual(Option.none())),
			message(Message.EditedDiscard({ expected, resource: "lumber", value: "2" })),
			// A missing discard editor must fail this story assertion.
			model(current => expect(Option.getOrThrow(current.discardDraft).fields.lumber).toBe("2")),
			message(Message.SubmittedDiscard({ draft })),
			Command.expectHas(
				SendFrame({
					message: {
						kind: "submit",
						id: 1,
						attempt: {
							kind: "discard",
							expected,
							cards: { lumber: 2, wool: 2, grain: 1, brick: 0, ore: 0 },
						},
					},
				}),
			),
			...answered(1),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			message(Message.EditedDiscard({ expected, resource: "brick", value: "4" })),
			model(current => {
				expect(current.discardDraft).toEqual(Option.none())
				expect(current.log.at(-1)).toBe("Seat B discarded 5 cards.")
			}),
		)
	})

	it("keeps a seat's discard draft and token while another owing seat discards first", () => {
		const game = discardGame()
		const room = fakeRoom(playing(game))
		const own = projectFor({ game, viewer: "B" }).turn
		const other = projectFor({ game, viewer: "C" }).turn

		// The fixture owes both seats' discards.
		if (own.kind !== "discarding" || other.kind !== "discarding")
			throw new Error("Expected discards")
		const { expected } = own

		const discarded = attemptTurn({
			game,
			attempt: {
				kind: "discard",
				expected: other.expected,
				cards: { lumber: 2, wool: 2, grain: 0, brick: 0, ore: 0 },
			},
		})

		// Abort the test when the engine refuses the fixture discard.
		if (discarded.kind !== "accepted") throw new Error("Expected seat C's discard to apply")
		const tab = room.tab("B")

		const pushed: View = {
			kind: "view",
			version: 8,
			view: {
				kind: "playing",
				viewer: "B",
				board: game.board,
				view: projectFor({ game: discarded.game, viewer: "B" }),
				action: Option.some({ seat: "C", kind: "discard" }),
			},
		}

		const draft = {
			expected,
			fields: { lumber: "2", wool: "2", grain: "1", brick: "0", ore: "0" },
		}

		story(
			room.update,
			given(tab),
			message(Message.EditedDiscard({ expected, resource: "lumber", value: "2" })),
			message(Message.ReceivedFrame({ epoch: tab.epoch, message: pushed })),
			model(current => {
				// A missing discard editor must fail this story assertion.
				expect(Option.getOrThrow(current.discardDraft)).toEqual({
					expected,
					fields: { lumber: "2", wool: "0", grain: "0", brick: "0", ore: "0" },
				})
				expect(current.log.at(-1)).toBe("Seat C discarded 4 cards.")
			}),
			message(Message.EditedDiscard({ expected, resource: "wool", value: "2" })),
			message(Message.EditedDiscard({ expected, resource: "grain", value: "1" })),
			model(current => expect(Option.getOrThrow(current.discardDraft)).toEqual(draft)),
			message(Message.SubmittedDiscard({ draft })),
			Command.expectHas(
				SendFrame({
					message: {
						kind: "submit",
						id: 1,
						attempt: {
							kind: "discard",
							expected,
							cards: { lumber: 2, wool: 2, grain: 1, brick: 0, ore: 0 },
						},
					},
				}),
			),
			...answered(1),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
		)
	})

	it("keeps trade edits to the captured proposal and drops them once the room holds the offer", () => {
		const game = purchaseGame()
		const room = fakeRoom(playing(game))
		const expected = { generation: game.generation, revision: game.revision, seat: "A" as const }
		const context = { kind: "proposal" as const, expected, to: "B" as const }
		const other = { ...context, to: "C" as const }
		const blank = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }
		const draft = { context, give: { ...blank, brick: "1" }, receive: { ...blank, ore: "1" } }

		story(
			room.update,
			given(room.tab("A")),
			message(Message.OpenedTrade({ context })),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			message(Message.EditedTrade({ context, side: "give", resource: "brick", value: "1" })),
			message(Message.OpenedTrade({ context: other })),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			message(Message.EditedTrade({ context, side: "give", resource: "brick", value: "9" })),
			message(Message.SubmittedTrade({ draft })),
			nothingSent,
			model(current => {
				// A missing trade editor must fail this story assertion.
				expect(Option.getOrThrow(current.tradeDraft).context).toEqual(other)
				expect(Option.getOrThrow(current.tradeDraft).give).toEqual(blank)
			}),
			message(Message.OpenedTrade({ context })),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			message(Message.EditedTrade({ context, side: "give", resource: "brick", value: "1" })),
			message(Message.EditedTrade({ context, side: "receive", resource: "ore", value: "1" })),
			message(Message.SubmittedTrade({ draft })),
			...answered(1),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			model(current => {
				expect(current.tradeDraft).toEqual(Option.none())
				expect(current.log.at(-1)).toBe("Seat A offered seat B give 1 brick; request 1 ore.")
			}),
			message(Message.EditedTrade({ context, side: "give", resource: "brick", value: "9" })),
			message(Message.SubmittedTrade({ draft })),
			nothingSent,
			model(current => expect(current.tradeDraft).toEqual(Option.none())),
		)
	})

	it("never sends a cancelled card choice, and drops the choice on the room's next view", () => {
		const game = developmentGame({ card: "monopoly", beforeRoll: false })
		const room = fakeRoom(playing(game))

		// Abort the test if the fixture has no required candidate.
		const choice = Option.getOrThrow(
			Array.head(developmentAttempts(projectFor({ game, viewer: "A" })).plays),
		)

		const { expected } = choice

		story(
			room.update,
			given(room.tab("A")),
			message(Message.ChoseDevelopment({ choice })),
			Command.resolve(
				FocusOnline({ selector: "#development-choice" }),
				Message.CompletedPlacementFocus(),
			),
			message(Message.CancelledDevelopment({ expected })),
			Command.resolve(
				FocusOnline({ selector: "#development-open-play-monopoly" }),
				Message.CompletedPlacementFocus(),
			),
			message(Message.SubmittedDevelopment({ choice })),
			nothingSent,
			model(current => expect(current.developmentChoice).toEqual(Option.none())),
			message(Message.ChoseDevelopment({ choice })),
			Command.resolve(
				FocusOnline({ selector: "#development-choice" }),
				Message.CompletedPlacementFocus(),
			),
			message(Message.AttemptedTurn({ attempt: choice })),
			...answered(1),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			model(current => expect(current.developmentChoice).toEqual(Option.none())),
			message(Message.SubmittedDevelopment({ choice })),
			nothingSent,
		)
	})

	it("clears the exchange after the room applies it, and sends a stale exchange unchanged for the room to refuse", () => {
		const game = purchaseGame()
		const turn = projectFor({ game, viewer: "A" }).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		// Abort the test if the fixture has no required candidate.
		const attempt = Option.getOrThrow(Array.head(turn.maritime))
		const room = fakeRoom(playing(game))
		const tab = room.tab("A")

		story(
			room.update,
			given(tab),
			message(Message.SelectedMaritime({ attempt: Option.some(attempt) })),
			model(current => expect(current.selectedMaritime).toEqual(Option.some(attempt))),
			message(Message.AttemptedTurn({ attempt })),
			...answered(1),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			model(current => expect(current.selectedMaritime).toEqual(Option.none())),
			message(Message.SelectedMaritime({ attempt: Option.some(attempt) })),
			model(current => expect(current.selectedMaritime).toEqual(Option.none())),
			message(Message.AttemptedTurn({ attempt })),
			Command.expectHas(SendFrame({ message: { kind: "submit", id: 2, attempt } })),
			...answered(2),
			model(current => {
				expect(current.placementError).toEqual(
					Option.some("The room rejected that action: stale-token. Choose a current action."),
				)
				expect(current.held).toEqual(room.tab("A").held)
			}),
		)
	})

	it("sends another seat's attempt unchanged for the room to refuse as wrong-seat", () => {
		const game = purchaseGame()
		const room = fakeRoom(playing(game))

		const attempt = {
			kind: "end-turn",
			expected: { generation: game.generation, revision: game.revision, seat: "A" },
		} as const

		story(
			room.update,
			given(room.tab("B")),
			message(Message.AttemptedTurn({ attempt })),
			Command.expectHas(SendFrame({ message: { kind: "submit", id: 1, attempt } })),
			...answered(1),
			model(current => {
				expect(current.placementError).toEqual(
					Option.some("The room rejected that action: it belongs to another seat."),
				)
				expect(current.held).toEqual(room.tab("B").held)
			}),
		)

		expect(room.table()).toEqual(playing(game))

		const setup = createSetup({ board: game.board, seatCount: 3, generation: 0 })
		const progress = projectSetup(setup).progress

		// The first step of a fresh setup is seat A's settlement.
		if (progress.kind !== "settlement") throw new Error("Expected a settlement")
		const placing = fakeRoom({ kind: "placing", setup })

		const placement = {
			expected: progress.expected,
			seat: "A",
			placement: { kind: "settlement", vertex: Array.getUnsafe(progress.legalVertices, 0) },
		} as const

		story(
			placing.update,
			given(placing.tab("B")),
			message(Message.AttemptedPlacement({ attempt: { kind: "setup", attempt: placement } })),
			...answered(1),
			model(current =>
				expect(current.placementError).toEqual(
					Option.some("The room rejected that action: it belongs to another seat."),
				),
			),
		)

		expect(placing.table()).toEqual({ kind: "placing", setup })
	})
})
