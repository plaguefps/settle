import type { LastAction, RoomStage } from "@settle/protocol"
import {
	attemptTurn,
	createSetup,
	Game,
	projectPlacement,
	type SeatId,
	type TurnAttempt,
} from "@settle/game-engine"
import { Array, Option } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { developmentGame } from "../../../test/fixtures/development-fixture"
import { purchaseGame } from "../../../test/fixtures/game-fixture"
import { frameOf, rollGame } from "../../../test/fixtures/room-fixture"
import { colorName, seatColors } from "../../lib/wording"
import { harvestOf, newsOf } from "./news"

const playing = (game: Game, viewer: SeatId) => frameOf({ game, viewer, version: 5 }).stage

type ChangeInput = {
	readonly before: Game
	readonly after: Game
	readonly viewer: SeatId
	readonly kind: LastAction["kind"]
}

/** One move by seat A, as `viewer`'s browser sees it. Every Monopoly here names ore. */
const change = ({ before, after, viewer, kind }: ChangeInput) => ({
	before: Option.some(playing(before, viewer)),
	after: playing(after, viewer),
	action: Option.some({
		seat: "A" as const,
		kind,
		auto: false,
		partner: Option.none(),
		resource: kind === "play-monopoly" ? Option.some("ore" as const) : Option.none(),
		exchange: Option.none(),
	}),
	names: colorName,
})

const newsFor = (input: ChangeInput) => newsOf({ ...change(input), wasAbsent: [], absent: [] })

const after = (game: Game, attempt: TurnAttempt) => {
	const result = attemptTurn({ game, attempt })

	// A rejected fixture action must abort the test.
	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.game
}

/** The turn seat A may take, which the fixtures leave open. */
const turnOf = (stage: RoomStage) => {
	if (stage.kind !== "playing" || stage.view.turn.kind !== "actions")
		throw new Error("Expected seat A's actions")

	return stage.view.turn
}

const withOre = (game: Game, seat: SeatId, ore: number): Game =>
	Game.make({
		...game,
		seats: Array.map(game.seats, item =>
			item.id === seat ? { ...item, hand: { ...item.hand, ore } } : item,
		),
	})

describe("news", () => {
	it("tells every other player what a Monopoly named, and what it took", () => {
		/** What each seat reads when A names ore and B holds `held` of it. */
		const told = (held: number) => {
			const game = withOre(
				withOre(developmentGame({ card: "monopoly", beforeRoll: false }), "B", held),
				"C",
				0,
			)

			const ore = Option.getOrThrow(
				Array.findFirst(
					turnOf(playing(game, "A")).plays,
					play => play.kind === "play-monopoly" && play.resource === "ore",
				),
			)

			return Array.map(["A", "B", "C"] as const, viewer =>
				newsFor({
					before: game,
					after: after(game, ore),
					viewer,
					kind: "play-monopoly",
				}),
			)
		}

		const news = (note: string) =>
			Option.some({ title: "Red played Monopoly", note, seat: "A", wait: 1100 })

		expect(told(4)).toEqual([Option.none(), news("You lost 4 ore."), news("They took 4 ore.")])
		expect(told(0)).toEqual([
			Option.none(),
			news("Nobody had any ore."),
			news("Nobody had any ore."),
		])
	})

	it("names a drawn card to its buyer alone", () => {
		const game = purchaseGame()
		const buy = Option.getOrThrow(turnOf(playing(game, "A")).buy)

		const told = (viewer: SeatId) =>
			newsFor({ before: game, after: after(game, buy), viewer, kind: "buy-development" })

		expect(told("A")).toEqual(
			Option.some({
				title: "You drew a Knight",
				note: "You can play it next turn.",
				seat: "A",
				wait: 850,
			}),
		)
		expect(told("B")).toEqual(Option.none())
	})

	it("says once that a player went quiet", () => {
		const still = playing(rollGame, "A")

		// The room plays for the player it stopped waiting for, so its move and the news come together.
		const quiet = {
			before: Option.some(still),
			after: still,
			action: Option.some({
				seat: "B" as const,
				kind: "roll" as const,
				auto: true,
				partner: Option.none(),
				resource: Option.none(),
				exchange: Option.none(),
			}),
			absent: ["B"] as const,
			names: colorName,
		}

		expect(Option.map(newsOf({ ...quiet, wasAbsent: [] }), ({ title }) => title)).toEqual(
			Option.some("Blue went quiet"),
		)
		expect(newsOf({ ...quiet, wasAbsent: ["B"] })).toEqual(Option.none())
		// A page that has just loaded finds the seat away.
		expect(newsOf({ ...quiet, before: Option.none(), wasAbsent: [] })).toEqual(Option.none())
	})

	it("says that a player went quiet while the pieces are still being placed", () => {
		const setup = createSetup({ board: rollGame.board, seatCount: 3, generation: 0 })

		const stage: RoomStage = {
			kind: "setup",
			viewer: "A",
			board: setup.board,
			view: projectPlacement({ setup, viewer: "A" }),
		}

		const quiet = {
			before: Option.some(stage),
			after: stage,
			action: Option.none(),
			wasAbsent: [],
			absent: ["B"] as const,
			names: colorName,
		}

		expect(Option.map(newsOf(quiet), ({ title }) => title)).toEqual(Option.some("Blue went quiet"))
	})
})

describe("the harvest", () => {
	it("counts what a roll paid every seat, and nothing for any other move", () => {
		const paid = withOre(purchaseGame(), "B", 0)
		const richer = withOre(purchaseGame(), "B", 2)

		const at = (kind: LastAction["kind"]) =>
			harvestOf(change({ before: paid, after: richer, viewer: "A", kind }), 9)

		expect(at("roll")).toEqual(Option.some({ at: 9, gains: [{ seat: "B", count: 2 }] }))
		expect(at("play-monopoly")).toEqual(Option.none())
	})
})

describe("seat colours", () => {
	it("are the ones the engine deals", () => {
		const stage = playing(rollGame, "A")

		// The fixture is a game in play.
		if (stage.kind !== "playing") throw new Error("Expected play")

		for (const { id, color } of stage.view.seats) expect(seatColors[id]).toBe(color)
	})
})
