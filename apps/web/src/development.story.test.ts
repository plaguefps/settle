import { projectLocalDevelopment } from "@settle/game-engine"
import { Array, Option } from "effect"
import { story, given, message, model, Command } from "foldkit/story"
import { it, expect } from "vite-plus/test"
import { developmentGame } from "../test/development-fixture"
import { init, update, Message, FocusPlacement } from "./main"

it("cancelled, concealed and reset card drafts cannot submit or restamp stale choices", () => {
	const game = developmentGame({ card: "monopoly", beforeRoll: false })
	// Abort the test if the fixture seat has no development hand.
	const hand = Option.getOrThrow(projectLocalDevelopment({ game, seat: "A" }))
	// Abort the test if the fixture has no required candidate.
	const choice = Option.getOrThrow(Array.head(hand.plays))
	const expected = choice.expected
	const draft = { id: 1, expected, choice: Option.some(choice) }

	story(
		update,
		given({ ...init(game.board).model, session: { kind: "playing", game } }),
		message(Message.RevealedDevelopment({ expected })),
		message(Message.ChoseDevelopment({ id: 1, expected, choice: Option.some(choice) })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		message(Message.CancelledDevelopment({ id: 1, expected })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		message(Message.ChoseDevelopment({ id: 1, expected, choice: Option.some(choice) })),
		message(Message.SubmittedDevelopment({ draft })),
		model(current => {
			expect(current.session).toEqual({ kind: "playing", game })
			// A concealed development hand must fail this story assertion.
			expect(Option.getOrThrow(current.developmentHand).choice).toEqual(Option.none())
		}),
		message(Message.ConcealedDevelopment({ expected })),
		message(Message.SubmittedDevelopment({ draft })),
		model(current => expect(current.session).toEqual({ kind: "playing", game })),
		message(Message.ClickedRestart()),
		message(Message.RevealedDevelopment({ expected })),
		message(Message.SubmittedDevelopment({ draft })),
		model(current => {
			expect(current.session.kind).toBe("placing")
			expect(current.developmentHand).toEqual(Option.none())
		}),
	)
})
