import { projectLocalDevelopment, projectGame, attemptTurn } from "@settle/game-engine"
import { Array, Option } from "effect"
import { scene, given, click, role, expect, selector, change, Command, text } from "foldkit/scene"
import { it } from "vite-plus/test"
import {
	developmentGame,
	winningDevelopmentPurchase,
	winningDevelopmentAction,
	scarcePlentyGame,
	limitedRoadGame,
} from "../test/development-fixture"
import { purchaseGame } from "../test/game-fixture"
import { winningRoadPurchase } from "../test/victory-fixture"
import { init, update, FocusPlacement, Message } from "./main"
import { view } from "./view"

it("conceals purchases and shows the new-card embargo only on reveal", () => {
	const game = purchaseGame()
	scene(
		{ update, view },
		given({ ...init(game.board).model, session: { kind: "playing", game } }),
		expect(text(/knight: /)).not.toExist(),
		click(role("button", { name: "Buy development card" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(text(/bought a development card/)).toExist(),
		expect(text(/knight: /)).not.toExist(),
		click(role("button", { name: "Reveal seat A development hand" })),
		expect(text("knight: 0 ready; 1 bought this turn")).toExist(),
		expect(role("button", { name: "Play knight" })).not.toExist(),
		click(role("button", { name: "Hide development hand" })),
		expect(text(/knight: /)).not.toExist(),
	)
})

for (const beforeRoll of [true, false])
	it(`plays Knight with ${beforeRoll ? "before" : "after"} roll timing`, () => {
		const game = developmentGame({ card: "knight", beforeRoll })
		scene(
			{ update, view },
			given({ ...init(game.board).model, session: { kind: "playing", game } }),
			click(role("button", { name: "Reveal seat A development hand" })),
			click(role("button", { name: "Play knight" })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			expect(text(/played a Knight. Move the robber/)).toExist(),
			expect(role("button", { name: "Roll dice" })).not.toExist(),
			expect(role("button", { name: "End turn" })).not.toExist(),
		)
	})

for (const card of ["year-of-plenty", "monopoly"] as const)
	it(`opens, cancels and submits projected ${card} choices`, () => {
		const game = developmentGame({ card, beforeRoll: false })
		// Abort the test if the fixture seat has no development hand.
		const hand = Option.getOrThrow(projectLocalDevelopment({ game, seat: "A" }))

		// Abort the test if its fixture card cannot be played.
		const attempt = Option.getOrThrow(
			Array.findFirst(hand.plays, play => play.kind === `play-${card}`),
		)

		const choice = attempt.kind === "play-monopoly" ? attempt.resource : "2 brick"
		scene(
			{ update, view },
			given({ ...init(game.board).model, session: { kind: "playing", game } }),
			click(role("button", { name: "Reveal seat A development hand" })),
			click(role("button", { name: `Choose ${card}` })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			click(role("button", { name: "Cancel card choice" })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			click(role("button", { name: `Choose ${card}` })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			change(selector("#development-choice"), choice),
			click(role("button", { name: "Play selected card" })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			expect(text(`Seat A played ${card}.`)).toExist(),
			expect(role("button", { name: "Reveal seat A development hand" })).toExist(),
		)
	})

it("requires both free roads independently of concealed hand", () => {
	const game = developmentGame({ card: "road-building", beforeRoll: true })
	scene(
		{ update, view },
		given({ ...init(game.board).model, session: { kind: "playing", game } }),
		click(role("button", { name: "Reveal seat A development hand" })),
		click(role("button", { name: "Play road-building" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(role("combobox", { name: "Free road target" })).toExist(),
		expect(role("button", { name: "Roll dice" })).not.toExist(),
		expect(role("button", { name: "End turn" })).not.toExist(),
	)
})

it("buys the winning hidden point through the actual control and announces exact totals", () => {
	const game = winningDevelopmentPurchase()
	scene(
		{ update, view },
		given({ ...init(game.board).model, session: { kind: "playing", game } }),
		click(role("button", { name: "Buy development card" })),
		Command.resolve(
			FocusPlacement({ selector: "#turn-status" }),
			Message.CompletedPlacementFocus(),
		),
		expect(
			text("Seat A wins with 10 points, including 2 hidden victory points. Game over."),
		).toExist(),
		expect(role("button", { name: "Buy development card" })).not.toExist(),
		expect(role("button", { name: "End turn" })).not.toExist(),
	)
})

it("places the newly projected second free road and returns to Roll", () => {
	const game = developmentGame({ card: "road-building", beforeRoll: true })
	// Abort the test if the fixture seat has no development hand.
	const local = Option.getOrThrow(projectLocalDevelopment({ game, seat: "A" }))

	// Abort the test if its fixture card cannot be played.
	const play = Option.getOrThrow(
		Array.findFirst(local.plays, attempt => attempt.kind === "play-road-building"),
	)

	const committed = attemptTurn({ game, attempt: play })

	// A rejected fixture action must abort the test.
	if (committed.kind !== "accepted") throw new Error("Expected card commitment")
	const first = projectGame({ game: committed.game }).turn

	// Abort the test when the fixture does not reach the required state.
	if (first.kind !== "free-roads") throw new Error("Expected first road")
	const placed = attemptTurn({ game: committed.game, attempt: Array.getUnsafe(first.roads, 0) })

	// A rejected fixture action must abort the test.
	if (placed.kind !== "accepted") throw new Error("Expected first placement")
	const second = projectGame({ game: placed.game }).turn

	// Abort the test when the fixture does not reach the required state.
	if (second.kind !== "free-roads") throw new Error("Expected second road")
	scene(
		{ update, view },
		given({ ...init(game.board).model, session: { kind: "playing", game } }),
		click(role("button", { name: "Reveal seat A development hand" })),
		click(role("button", { name: "Play road-building" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		change(selector("#placement-target"), Array.getUnsafe(first.roads, 0).edge),
		click(role("button", { name: "Place free road" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		change(selector("#placement-target"), Array.getUnsafe(second.roads, 0).edge),
		click(role("button", { name: "Place free road" })),
		Command.resolve(FocusPlacement({ selector: "#roll" }), Message.CompletedPlacementFocus()),
		expect(role("button", { name: "Roll dice" })).toExist(),
		expect(role("combobox", { name: "Free road target" })).not.toExist(),
	)
})

for (const card of ["knight", "road-building"] as const)
	it(`stops a winning ${card} before further effect work`, () => {
		const game = winningDevelopmentAction(card)
		const setup = winningRoadPurchase()
		scene(
			{ update, view },
			given({ ...init(game.board).model, session: { kind: "playing", game } }),
			click(role("button", { name: "Reveal seat A development hand" })),
			click(role("button", { name: `Play ${card}` })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			...(card === "road-building" && setup.attempt.target.kind === "road"
				? [
						change(selector("#placement-target"), setup.attempt.target.edge),
						click(role("button", { name: "Place free road" })),
						Command.resolve(
							FocusPlacement({ selector: "#turn-status" }),
							Message.CompletedPlacementFocus(),
						),
					]
				: []),
			expect(
				text("Seat A wins with 10 points, including 0 hidden victory points. Game over."),
			).toExist(),
			expect(role("combobox", { name: "Free road target" })).not.toExist(),
			expect(role("combobox", { name: "Robber hex target" })).not.toExist(),
			expect(role("button", { name: "Roll dice" })).not.toExist(),
		)
	})

it("uses the engine's one-card scarcity choice and hides zero-bank play", () => {
	const game = scarcePlentyGame(1)
	scene(
		{ update, view },
		given({ ...init(game.board).model, session: { kind: "playing", game } }),
		click(role("button", { name: "Reveal seat A development hand" })),
		click(role("button", { name: "Choose year-of-plenty" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(role("option", { name: "1 ore" })).toExist(),
		click(role("button", { name: "Play selected card" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(text("Seat A played year-of-plenty.")).toExist(),
		click(role("button", { name: "Reveal seat A development hand" })),
		expect(role("button", { name: "Choose year-of-plenty" })).not.toExist(),
	)
	const empty = scarcePlentyGame(0)
	scene(
		{ update, view },
		given({ ...init(empty.board).model, session: { kind: "playing", game: empty } }),
		click(role("button", { name: "Reveal seat A development hand" })),
		expect(text("year-of-plenty: 1 ready; 0 bought this turn")).toExist(),
		expect(role("button", { name: "Choose year-of-plenty" })).not.toExist(),
	)
})

it("automatically ends free roads when the last piece is placed and offers no zero-supply play", () => {
	const game = limitedRoadGame(14)

	// Abort the fixture if its required playable card is unavailable.
	const play = Option.getOrThrow(
		// Abort the test if the fixture seat has no development hand.
		Array.head(Option.getOrThrow(projectLocalDevelopment({ game, seat: "A" })).plays),
	)

	const committed = attemptTurn({ game, attempt: play })

	// A rejected fixture action must abort the test.
	if (committed.kind !== "accepted") throw new Error("Expected free roads")
	const free = projectGame({ game: committed.game }).turn

	// Abort the test when the fixture does not reach the required state.
	if (free.kind !== "free-roads") throw new Error("Expected free road")
	scene(
		{ update, view },
		given({ ...init(game.board).model, session: { kind: "playing", game } }),
		click(role("button", { name: "Reveal seat A development hand" })),
		click(role("button", { name: "Play road-building" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		change(selector("#placement-target"), Array.getUnsafe(free.roads, 0).edge),
		click(role("button", { name: "Place free road" })),
		Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
		expect(role("button", { name: "End turn" })).toExist(),
		expect(role("combobox", { name: "Free road target" })).not.toExist(),
	)
	const empty = limitedRoadGame(15)
	scene(
		{ update, view },
		given({ ...init(empty.board).model, session: { kind: "playing", game: empty } }),
		click(role("button", { name: "Reveal seat A development hand" })),
		expect(role("button", { name: "Play road-building" })).not.toExist(),
	)
})

for (const beforeRoll of [true, false])
	it(`resumes Knight ${beforeRoll ? "before" : "after"} roll without changing dice`, () => {
		const game = developmentGame({ card: "knight", beforeRoll })

		// Abort the fixture if its required playable card is unavailable.
		const play = Option.getOrThrow(
			// Abort the test if the fixture seat has no development hand.
			Array.head(Option.getOrThrow(projectLocalDevelopment({ game, seat: "A" })).plays),
		)

		const committed = attemptTurn({ game, attempt: play })

		// A rejected fixture action must abort the test.
		if (committed.kind !== "accepted") throw new Error("Expected Knight")
		const robber = projectGame({ game: committed.game }).turn

		// Abort the test when the fixture does not reach the required state.
		if (robber.kind !== "moving-robber") throw new Error("Expected robber")

		// Abort the fixture if its required robber move is unavailable.
		const move = Option.getOrThrow(
			Array.findFirst(robber.moves, attempt => {
				const result = attemptTurn({ game: committed.game, attempt })

				return (
					result.kind === "accepted" &&
					result.game.progress.kind === "running" &&
					result.game.progress.activity.kind === "ready"
				)
			}),
		)

		scene(
			{ update, view },
			given({ ...init(game.board).model, session: { kind: "playing", game } }),
			click(role("button", { name: "Reveal seat A development hand" })),
			click(role("button", { name: "Play knight" })),
			Command.resolve(FocusPlacement, Message.CompletedPlacementFocus()),
			change(selector("#placement-target"), move.target.hex),
			click(role("button", { name: "Move robber to hex" })),
			Command.resolve(
				FocusPlacement({ selector: beforeRoll ? "#roll" : "#maritime-pair" }),
				Message.CompletedPlacementFocus(),
			),
			expect(role("button", { name: beforeRoll ? "Roll dice" : "End turn" })).toExist(),
			...(beforeRoll
				? [expect(text(/Dice /)).not.toExist()]
				: [expect(text("Dice 1 + 1 = 2")).toExist()]),
		)
	})
