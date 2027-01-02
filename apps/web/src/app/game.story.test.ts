import { createSetup, projectFor, projectSetup, type Game } from "@settle/game-engine"
import { Array, Effect, Option, type Scope } from "effect"
import { Story } from "effect/ui/testing"
import { describe, expect, it } from "vite-plus/test"
import { fakeRoom, type FakeRoom } from "../../test/fakes/fake-room"
import { purchaseGame } from "../../test/fixtures/game-fixture"
import { code, origin } from "../../test/fixtures/room-fixture"
import { standardSound } from "../audio/settings"
import { standardScale } from "../display/settings"
import { AppNoDeps } from "./application"
import { Message } from "./message"
import { SendFrame } from "./root"

const playing = (game: Game) => ({ kind: "playing", game }) as const

type Steps = Story.Steps<typeof AppNoDeps>

/** A story of the page with `room` behind it, run to its end check. */
const story = (room: FakeRoom, steps: (s: Steps) => void) =>
	(
		Effect.map(
			Story.make(AppNoDeps, {
				origin,
				code: Option.some(code),
				sound: standardSound,
				scale: standardScale,
				signInError: Option.none(),
			}),
			steps,
		) satisfies Effect.Effect<void, never, Scope.Scope>
	).pipe(Effect.scoped, Effect.runSync)

describe("attempts", () => {
	it("sends a stale exchange unchanged for the room to refuse", () => {
		const game = purchaseGame()
		const turn = projectFor({ game, viewer: "A" }).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")
		// Abort the test if the fixture has no required candidate.
		const attempt = Option.getOrThrow(Array.head(turn.maritime))
		const room = fakeRoom(playing(game))
		const tab = room.tab("A")

		story(room, s => {
			s.given(tab).send(Message.AttemptedTurn({ attempt })).pipe(room.as("A").answers(1))
			s.send(Message.AttemptedTurn({ attempt }))
				.expectHas(SendFrame.make({ message: { kind: "submit", id: 2, attempt } }))
				.pipe(room.as("A").answered(2))
			expect(s.model.placementError).toEqual(
				Option.some("The game moved on before that move arrived. Try again."),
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
			expect(s.model.placementError).toEqual(Option.some("That was not your move to make."))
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
			expect(s.model.placementError).toEqual(Option.some("That was not your move to make."))
		})

		expect(placing.table()).toEqual({ kind: "placing", setup })
	})
})
