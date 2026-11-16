import { projectFor, type Game, type SeatId } from "@settle/game-engine"
import { Array, Option } from "effect"
import { change, Command, expect, given, role, scene, selector, text, click, type SceneStep } from "foldkit/scene"
import { it } from "vite-plus/test"
import { purchaseGame } from "../test/game-fixture"
import { fakeRoom, roomAnswers, type FakeRoom } from "../test/online-room"
import { onlineView } from "./lobby-view"
import { type Message } from "./main"
import { FocusOnline, type OnlineModel } from "./online"

const playing = (game: Game) => ({ kind: "playing", game }) as const

const tab = (
	room: FakeRoom,
	viewer: SeatId,
	...steps: ReadonlyArray<SceneStep<OnlineModel, Message, never>>
) => scene({ update: room.update, view: onlineView }, given(room.tab(viewer)), ...steps)

it("buys a city through the room with the captured controls, then ends the turn", () => {
	const game = purchaseGame()
	const turn = projectFor({ game, viewer: "A" }).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "actions") throw new Error("Expected actions")

	// Abort the fixture if its required build is unavailable.
	const city = Option.getOrThrow(
		Array.findFirst(turn.builds, attempt => attempt.target.kind === "city"),
	)

	// Abort the test when the fixture does not reach the required state.
	if (city.target.kind !== "city") throw new Error("Expected city")
	const room = fakeRoom({ table: playing(game) })

	tab(
		room,
		"A",
		change(selector("#build-kind"), "city"),
		change(selector("#placement-target"), city.target.vertex),
		click(role("button", { name: "Build city" })),
		roomAnswers(1),
		expect(text(`Seat A placed a city at ${city.target.vertex}.`)).toExist(),
		click(role("button", { name: "End turn" })),
		roomAnswers(2),
		expect(text("Seat A ended turn. Seat B to roll.")).toExist(),
		expect(role("button", { name: "Roll dice" })).not.toExist(),
	)

	tab(room, "B", expect(role("button", { name: "Roll dice" })).toExist())
})
