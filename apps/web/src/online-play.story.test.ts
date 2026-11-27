import { Component } from "@effect/ui"
import { Story } from "@effect/ui/testing"
import { createSetup, projectFor, projectSetup, type Game } from "@settle/game-engine"
import { Array, Effect, Option, type Scope } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { developmentGame } from "../test/development-fixture"
import { purchaseGame } from "../test/game-fixture"
import { code, discardGame, origin } from "../test/online-fixture"
import { fakeRoom, rollingRoom, type FakeRoom } from "../test/online-room"
import { AppNoDeps } from "./application"
import { developmentAttempts } from "./development-view"
import { Message } from "./message"
import { FocusOnline, SendFrame } from "./online"

const playing = (game: Game) => ({ kind: "playing", game }) as const

type Steps = Story.Steps<typeof AppNoDeps>

/** A story of the page with `room` behind it, run to its end check. */
const story = (room: FakeRoom, steps: (s: Steps) => void) =>
	Effect.runSync(
		Effect.scoped(
			Effect.map(
				Story.make(AppNoDeps, { origin, code: Option.some(code) }),
				steps,
			) satisfies Effect.Effect<void, never, Scope.Scope>,
		),
	)

/** The tab holds no action awaiting the room's answer. */
const nothingSent = (s: Steps) =>
	s.check(current => expect(current.model.pending).toEqual(Option.none()))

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

		story(room, s => {
			s.given(tab).send(
				Message.EditedDiscard({
					expected: { ...expected, seat: "C" },
					resource: "brick",
					value: "3",
				}),
			)
			expect(s.model.discardDraft).toEqual(Option.none())
			s.send(Message.EditedDiscard({ expected, resource: "lumber", value: "2" }))
			// A missing discard editor must fail this story assertion.
			expect(Option.getOrThrow(s.model.discardDraft).fields.lumber).toBe("2")
			s.send(Message.SubmittedDiscard({ draft }))
				.expectHas(
					SendFrame.make({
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
				)
				.pipe(room.as("B").answers(1))
				.send(Message.EditedDiscard({ expected, resource: "brick", value: "4" }))
			expect(s.model.discardDraft).toEqual(Option.none())
			expect(s.model.log.at(-1)).toBe("Seat B discarded 5 cards.")
		})
	})

	it("keeps a seat's discard draft and token while another owing seat discards first", () => {
		const game = discardGame()
		const room = rollingRoom({ table: playing(game), dice: [], watching: ["B"] })
		const own = projectFor({ game, viewer: "B" }).turn
		const other = projectFor({ game, viewer: "C" }).turn

		// The fixture owes both seats' discards.
		if (own.kind !== "discarding" || other.kind !== "discarding")
			throw new Error("Expected discards")
		const { expected } = own
		const tab = room.tab("B")

		story(room, s => {
			s.given(room.tab("C"))
				.send(
					Message.SubmittedDiscard({
						draft: {
							expected: other.expected,
							fields: { lumber: "2", wool: "2", grain: "0", brick: "0", ore: "0" },
						},
					}),
				)
				.pipe(room.as("C").answers(1))
		})

		// The room pushed seat C's discard to seat B's watching tab.
		const pushed = Option.getOrThrow(room.watched("B").model.held)

		const draft = {
			expected,
			fields: { lumber: "2", wool: "2", grain: "1", brick: "0", ore: "0" },
		}

		story(room, s => {
			s.given(tab)
				.send(Message.EditedDiscard({ expected, resource: "lumber", value: "2" }))
				.send(Message.ReceivedFrame({ epoch: tab.epoch, message: pushed }))
			// A missing discard editor must fail this story assertion.
			expect(Option.getOrThrow(s.model.discardDraft)).toEqual({
				expected,
				fields: { lumber: "2", wool: "0", grain: "0", brick: "0", ore: "0" },
			})
			expect(s.model.log.at(-1)).toBe("Seat C discarded 4 cards.")
			s.send(Message.EditedDiscard({ expected, resource: "wool", value: "2" })).send(
				Message.EditedDiscard({ expected, resource: "grain", value: "1" }),
			)
			expect(Option.getOrThrow(s.model.discardDraft)).toEqual(draft)
			s.send(Message.SubmittedDiscard({ draft }))
				.expectHas(
					SendFrame.make({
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
				)
				.pipe(room.as("B").answers(1))
			expect(s.model.discardDraft).toEqual(Option.none())
			expect(s.model.log.at(-1)).toBe("Seat B discarded 5 cards.")
		})
	})

	it("keeps trade edits to the captured proposal and drops them once the room holds the offer", () => {
		const game = purchaseGame()
		const room = fakeRoom(playing(game))
		const expected = { generation: game.generation, revision: game.revision, seat: "A" as const }
		const context = { kind: "proposal" as const, expected, to: "B" as const }
		const other = { ...context, to: "C" as const }
		const blank = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }
		const draft = { context, give: { ...blank, brick: "1" }, receive: { ...blank, ore: "1" } }

		story(room, s => {
			s.given(room.tab("A"))
				.send(Message.OpenedTrade({ context }))
				.resolve(FocusOnline, Component.noop)
				.send(Message.EditedTrade({ context, side: "give", resource: "brick", value: "1" }))
				.send(Message.OpenedTrade({ context: other }))
				.resolve(FocusOnline, Component.noop)
				.send(Message.EditedTrade({ context, side: "give", resource: "brick", value: "9" }))
				.send(Message.SubmittedTrade({ draft }))
				.pipe(nothingSent)
			// A missing trade editor must fail this story assertion.
			expect(Option.getOrThrow(s.model.tradeDraft).context).toEqual(other)
			expect(Option.getOrThrow(s.model.tradeDraft).give).toEqual(blank)
			s.send(Message.OpenedTrade({ context }))
				.resolve(FocusOnline, Component.noop)
				.send(Message.EditedTrade({ context, side: "give", resource: "brick", value: "1" }))
				.send(Message.EditedTrade({ context, side: "receive", resource: "ore", value: "1" }))
				.send(Message.SubmittedTrade({ draft }))
				.pipe(room.as("A").answers(1))
			expect(s.model.tradeDraft).toEqual(Option.none())
			expect(s.model.log.at(-1)).toBe("Seat A offered seat B give 1 brick; request 1 ore.")
			s.send(Message.EditedTrade({ context, side: "give", resource: "brick", value: "9" }))
				.send(Message.SubmittedTrade({ draft }))
				.pipe(nothingSent)
			expect(s.model.tradeDraft).toEqual(Option.none())
		})
	})

	it("never sends a cancelled card choice, and drops the choice on the room's next view", () => {
		const game = developmentGame({ card: "monopoly", beforeRoll: false })
		const room = fakeRoom(playing(game))

		// Abort the test if the fixture has no required candidate.
		const choice = Option.getOrThrow(
			Array.head(developmentAttempts(projectFor({ game, viewer: "A" })).plays),
		)

		const { expected } = choice

		story(room, s => {
			s.given(room.tab("A"))
				.send(Message.ChoseDevelopment({ choice }))
				.resolve(FocusOnline.make({ selector: "#development-choice" }), Component.noop)
				.send(Message.CancelledDevelopment({ expected }))
				.resolve(FocusOnline.make({ selector: "#development-open-play-monopoly" }), Component.noop)
				.send(Message.SubmittedDevelopment({ choice }))
				.pipe(nothingSent)
			expect(s.model.developmentChoice).toEqual(Option.none())
			s.send(Message.ChoseDevelopment({ choice }))
				.resolve(FocusOnline.make({ selector: "#development-choice" }), Component.noop)
				.send(Message.AttemptedTurn({ attempt: choice }))
				.pipe(room.as("A").answers(1))
			expect(s.model.developmentChoice).toEqual(Option.none())
			s.send(Message.SubmittedDevelopment({ choice })).pipe(nothingSent)
		})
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

		story(room, s => {
			s.given(tab).send(Message.SelectedMaritime({ attempt: Option.some(attempt) }))
			expect(s.model.selectedMaritime).toEqual(Option.some(attempt))
			s.send(Message.AttemptedTurn({ attempt })).pipe(room.as("A").answers(1))
			expect(s.model.selectedMaritime).toEqual(Option.none())
			s.send(Message.SelectedMaritime({ attempt: Option.some(attempt) }))
			expect(s.model.selectedMaritime).toEqual(Option.none())
			s.send(Message.AttemptedTurn({ attempt }))
				.expectHas(SendFrame.make({ message: { kind: "submit", id: 2, attempt } }))
				.pipe(room.as("A").answered(2))
			expect(s.model.placementError).toEqual(
				Option.some("The room rejected that action: stale-token. Choose a current action."),
			)
			expect(s.model.held).toEqual(room.tab("A").held)
		})
	})

	it("sends another seat's attempt unchanged for the room to refuse as wrong-seat", () => {
		const game = purchaseGame()
		const room = fakeRoom(playing(game))

		const attempt = {
			kind: "end-turn",
			expected: { generation: game.generation, revision: game.revision, seat: "A" },
		} as const

		story(room, s => {
			s.given(room.tab("B"))
				.send(Message.AttemptedTurn({ attempt }))
				.expectHas(SendFrame.make({ message: { kind: "submit", id: 1, attempt } }))
				.pipe(room.as("B").answered(1))
			expect(s.model.placementError).toEqual(
				Option.some("The room rejected that action: it belongs to another seat."),
			)
			expect(s.model.held).toEqual(room.tab("B").held)
		})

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

		story(placing, s => {
			s.given(placing.tab("B"))
				.send(Message.AttemptedPlacement({ attempt: { kind: "setup", attempt: placement } }))
				.pipe(placing.as("B").answered(1))
			expect(s.model.placementError).toEqual(
				Option.some("The room rejected that action: it belongs to another seat."),
			)
		})

		expect(placing.table()).toEqual({ kind: "placing", setup })
	})
})
