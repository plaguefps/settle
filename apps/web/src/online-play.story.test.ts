import { createSetup, projectFor, projectSetup, type Game } from "@settle/game-engine"
import { Array, Option } from "effect"
import { Command, given, message, model, story } from "foldkit/story"
import { describe, expect, it } from "vite-plus/test"
import { developmentGame } from "../test/development-fixture"
import { purchaseGame } from "../test/game-fixture"
import { discardGame } from "../test/online-fixture"
import { fakeRoom } from "../test/online-room"
import { developmentAttempts } from "./development-view"
import { choiceOf, Message } from "./message"
import { AwaitReply, FocusOnline, SendFrame, type OnlineModel } from "./online"

const playing = (game: Game) => ({ kind: "playing", game }) as const

/** The room answers frame `id` before the reply timer, which fires afterwards and is ignored. */
const answered = (id: number) => [
	Command.resolve(SendFrame, Message.SentFrame({ id })),
	Command.resolve(AwaitReply, Message.TimedOutReply({ id })),
]

const nothingSent = model((current: OnlineModel) => expect(current.pending).toEqual(Option.none()))

describe("online drafts", () => {
	it("ignores discard edits from a seat that owes none, and closes the draft quietly once the room takes it", () => {
		const room = fakeRoom(playing(discardGame()))
		const turn = projectFor({ game: discardGame(), viewer: "B" }).turn

		// The fixture owes seat B's discard first.
		if (turn.kind !== "discarding") throw new Error("Expected seat B to discard")
		const expected = turn.expected

		story(
			room.update,
			given(room.tab("C")),
			message(Message.EditedDiscard({ resource: "brick", value: "3" })),
			model(current => expect(current.discardDraft).toEqual(Option.none())),
		)

		story(
			room.update,
			given(room.tab("B")),
			message(Message.EditedDiscard({ resource: "lumber", value: "2" })),
			message(Message.EditedDiscard({ resource: "wool", value: "2" })),
			message(Message.EditedDiscard({ resource: "grain", value: "1" })),
			// A missing discard editor must fail this story assertion.
			model(current => expect(Option.getOrThrow(current.discardDraft).lumber).toBe("2")),
			message(Message.SubmittedDiscard({ expected })),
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
			message(Message.EditedDiscard({ resource: "brick", value: "4" })),
			model(current => {
				expect(current.discardDraft).toEqual(Option.none())
				expect(current.draftNotice).toEqual(Option.none())
				expect(current.log.at(-1)).toBe("Seat B discarded 5 cards.")
			}),
		)
	})

	it("keeps trade edits to the opened target and closes the draft quietly once the room holds the offer", () => {
		const game = purchaseGame()
		const room = fakeRoom(playing(game))
		const expected = { generation: game.generation, revision: game.revision, seat: "A" as const }
		const target = { kind: "proposal" as const, to: "B" as const }
		const other = { ...target, to: "C" as const }
		const blank = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }

		story(
			room.update,
			given(room.tab("A")),
			message(Message.OpenedTrade({ target })),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			message(Message.EditedTrade({ target, side: "give", resource: "brick", value: "1" })),
			message(Message.OpenedTrade({ target: other })),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			message(Message.EditedTrade({ target, side: "give", resource: "brick", value: "9" })),
			message(Message.SubmittedTrade({ target, expected })),
			nothingSent,
			model(current => {
				// A missing trade editor must fail this story assertion.
				expect(Option.getOrThrow(current.tradeDraft)).toMatchObject(other)
				expect(Option.getOrThrow(current.tradeDraft).give).toEqual(blank)
			}),
			message(Message.OpenedTrade({ target })),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			message(Message.EditedTrade({ target, side: "give", resource: "brick", value: "1" })),
			message(Message.EditedTrade({ target, side: "receive", resource: "ore", value: "1" })),
			message(Message.SubmittedTrade({ target, expected })),
			...answered(1),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			model(current => {
				expect(current.tradeDraft).toEqual(Option.none())
				expect(current.draftNotice).toEqual(Option.none())
				expect(current.log.at(-1)).toBe("Seat A offered seat B give 1 brick; request 1 ore.")
			}),
			message(Message.EditedTrade({ target, side: "give", resource: "brick", value: "9" })),
			message(Message.SubmittedTrade({ target, expected })),
			nothingSent,
			model(current => expect(current.tradeDraft).toEqual(Option.none())),
		)
	})

	it("never sends a cancelled or concealed card choice, and keeps the hand revealed through the room's next view", () => {
		const game = developmentGame({ card: "monopoly", beforeRoll: false })
		const room = fakeRoom(playing(game))

		// Abort the test if the fixture has no required candidate.
		const attempt = Option.getOrThrow(
			Array.head(developmentAttempts(projectFor({ game, viewer: "A" })).plays),
		)

		const choice = choiceOf(attempt)

		story(
			room.update,
			given(room.tab("A")),
			message(Message.RevealedDevelopment()),
			message(Message.ChoseDevelopment({ id: 1, choice })),
			Command.resolve(
				FocusOnline({ selector: "#development-choice" }),
				Message.CompletedPlacementFocus(),
			),
			message(Message.CancelledDevelopment({ id: 1 })),
			Command.resolve(
				FocusOnline({ selector: "#development-open-play-monopoly" }),
				Message.CompletedPlacementFocus(),
			),
			message(Message.ChoseDevelopment({ id: 1, choice })),
			message(Message.SubmittedDevelopment({ id: 1, attempt })),
			nothingSent,
			// A concealed development hand must fail this story assertion.
			model(current =>
				expect(Option.getOrThrow(current.developmentHand).choice).toEqual(Option.none()),
			),
			message(Message.ConcealedDevelopment()),
			message(Message.SubmittedDevelopment({ id: 2, attempt })),
			nothingSent,
			message(Message.RevealedDevelopment()),
			message(Message.AttemptedTurn({ attempt })),
			...answered(1),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			model(current =>
				expect(current.developmentHand).toEqual(Option.some({ id: 3, choice: Option.none() })),
			),
			message(Message.SubmittedDevelopment({ id: 3, attempt })),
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
			Command.resolve(
				FocusOnline({ selector: "#maritime-pair" }),
				Message.CompletedPlacementFocus(),
			),
			model(current => {
				expect(current.placementError).toEqual(
					Option.some(
						"Another action reached the room first, so yours was not applied. Choose a current action.",
					),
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
			Command.resolve(FocusOnline({ selector: "#turn-status" }), Message.CompletedPlacementFocus()),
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
			Command.resolve(
				FocusOnline({ selector: "#setup-status" }),
				Message.CompletedPlacementFocus(),
			),
			model(current =>
				expect(current.placementError).toEqual(
					Option.some("The room rejected that action: it belongs to another seat."),
				),
			),
		)

		expect(placing.table()).toEqual({ kind: "placing", setup })
	})
})

describe("online drafts across another seat's views", () => {
	const stocked = () => {
		const base = purchaseGame()

		return {
			...base,
			seats: Array.map(base.seats, seat => ({
				...seat,
				hand: { brick: 3, lumber: 3, wool: 3, grain: 3, ore: 3 },
			})),
		}
	}

	const tokenOf = (game: Game, seat: "A" | "B" | "C") => ({
		generation: game.generation,
		revision: game.revision,
		seat,
	})

	const target = { kind: "proposal", to: "A" } as const
	const blank = { brick: "0", lumber: "0", wool: "0", grain: "0", ore: "0" }
	const typed = { brick: "2", lumber: "0", wool: "0", grain: "0", ore: "0" }

	const typing = [
		message(Message.OpenedTrade({ target })),
		Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
		message(Message.EditedTrade({ target, side: "give", resource: "brick", value: "2" })),
	]

	it("keeps a draft field for field while it is offered, and closes it with a reason once it is not", () => {
		const game = stocked()
		const room = fakeRoom(playing(game))
		const b = room.tab("B")
		room.act("A", { kind: "buy-development", expected: tokenOf(game, "A") })
		const bought = room.frame("B")
		const afterPurchase = room.table()

		// The purchase leaves the room in play.
		if (afterPurchase.kind !== "playing") throw new Error("Expected play")

		room.act("A", {
			kind: "propose-trade",
			expected: tokenOf(afterPurchase.game, "A"),
			to: "C",
			terms: {
				give: { brick: 1, lumber: 0, wool: 0, grain: 0, ore: 0 },
				receive: { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 1 },
			},
		})

		story(
			room.update,
			given(b),
			...typing,
			message(Message.ReceivedFrame({ epoch: 1, message: bought })),
			Command.expectNone(),
			model(current => {
				expect(current.tradeDraft).toEqual(Option.some({ ...target, give: typed, receive: blank }))
				expect(current.draftNotice).toEqual(Option.none())
			}),
			message(Message.ReceivedFrame({ epoch: 1, message: room.frame("B") })),
			Command.expectHas(FocusOnline({ selector: "#turn-status" })),
			model(current => {
				expect(current.tradeDraft).toEqual(Option.none())
				expect(current.draftNotice).toEqual(
					Option.some(
						"Your trade offer to seat A closed because seat A offered seat C a trade, and no one else may propose while it is open.",
					),
				)
			}),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
		)
	})

	it("closes a draft without moving focus while its own submit waits, and lets the refusal move focus", () => {
		const game = stocked()
		const room = fakeRoom(playing(game))
		const b = room.tab("B")
		room.act("A", { kind: "end-turn", expected: tokenOf(game, "A") })

		story(
			room.update,
			given(b),
			...typing,
			message(Message.SubmittedTrade({ target, expected: tokenOf(game, "B") })),
			Command.resolve(SendFrame, Message.SentFrame({ id: 1 })),
			Command.expectExact(AwaitReply, FocusOnline({ selector: "#roll" })),
			model(current => {
				expect(current.pending).toEqual(Option.none())
				expect(current.tradeDraft).toEqual(Option.none())
				expect(current.draftNotice).toEqual(
					Option.some("Your trade offer to seat A closed because seat A ended the turn."),
				)
				expect(current.placementError).toEqual(
					Option.some(
						"Another action reached the room first, so yours was not applied. Choose a current action.",
					),
				)
			}),
			Command.resolve(AwaitReply, Message.TimedOutReply({ id: 1 })),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
		)
	})
})
