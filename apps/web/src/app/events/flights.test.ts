import type { Dice, SeatId } from "@settle/game-engine"
import type { RoomSnapshot } from "@settle/protocol"
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	Game,
	projectDraw,
	projectFor,
	projectPlacement,
	projectSetup,
	resolveRoll,
	type Setup,
} from "@settle/game-engine"
import { Array, Option } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { frameOf, rollGame } from "../../../test/fixtures/room-fixture"
import { arrivingAt, type Flight, flightsOf, landedHand } from "./flights"

const stageFor = (game: Game, viewer: SeatId) => frameOf({ game, viewer, version: 5 }).stage

const viewOf = (game: Game, viewer: SeatId) => projectFor({ game, viewer })

const rolled = (game: Game, dice: Dice) => {
	const { turn } = viewOf(game, "A")

	// The fixtures leave seat A to roll.
	if (turn.kind !== "awaiting-roll") throw new Error("Expected a roll")
	const asked = attemptTurn({ game, attempt: turn.roll })

	if (asked.kind !== "accepted") throw new Error(asked.reason.kind)
	const draw = Option.getOrThrow(projectDraw({ game: asked.game }))

	if (draw.kind !== "roll-pending") throw new Error("Expected a pending roll")
	const result = resolveRoll({ game: asked.game, request: draw.request, dice })

	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.game
}

const flightsFor = (before: Game, after: Game, viewer: SeatId) =>
	flightsOf({
		before: Option.some(stageFor(before, viewer)),
		after: stageFor(after, viewer),
		action: Option.some({ seat: "A", kind: "roll", auto: false, partner: Option.none() }),
		version: 5,
	})

const seats = ["A", "B", "C"] as const

const gainOf = (before: Game, after: Game, seat: SeatId) => {
	const count = (game: Game) =>
		Option.getOrThrow(Array.findFirst(viewOf(game, "A").seats, ({ id }) => id === seat)).handCount

	return count(after) - count(before)
}

const everyDice: ReadonlyArray<Dice> = [
	[1, 1],
	[1, 2],
	[2, 2],
	[2, 3],
	[3, 3],
	[4, 4],
	[4, 5],
	[5, 5],
	[5, 6],
	[6, 6],
]

const cities: Game = Game.make({
	...rollGame,
	buildings: Array.map(rollGame.buildings, piece => ({ ...piece, kind: "city" as const })),
})

describe("the cards a roll pays", () => {
	for (const [name, game] of [
		["settlements", rollGame],
		["cities", cities],
	] as const)
		it(`fly one by one to every seat the engine paid for its ${name}, in every tab alike`, () => {
			for (const dice of everyDice) {
				const after = rolled(game, dice)
				const flights = flightsFor(game, after, "A")

				for (const seat of seats) {
					expect(arrivingAt({ flights, seat })).toHaveLength(gainOf(game, after, seat))
					expect(landedHand({ flights, seat })(viewOf(after, seat).own.hand)).toEqual(
						viewOf(game, seat).own.hand,
					)
				}

				expect(flightsFor(game, after, "C")).toEqual(flights)
			}
		})

	it("leave only tiles with the number, and not the one the robber blocks", () => {
		const paying = flightsFor(rollGame, rolled(rollGame, [2, 2]), "A")
		const [first] = paying

		// The fixture board pays a four.
		if (first?.from.kind !== "hex") throw new Error("Expected a card from a tile")
		const { hex } = first.from
		const blocked = Game.make({ ...rollGame, robber: hex })

		expect(
			Array.filter(
				flightsFor(blocked, rolled(blocked, [2, 2]), "A"),
				({ from }) => from.kind === "hex" && from.hex === hex,
			),
		).toEqual([])
	})

	it("do not fly when the bank could not pay them", () => {
		const after = rolled(rollGame, [2, 2])
		const unpaid = stageFor(rollGame, "A")

		if (unpaid.kind !== "playing") throw new Error("Expected play")
		const next = stageFor(after, "A")

		if (next.kind !== "playing") throw new Error("Expected play")

		expect(
			flightsOf({
				before: Option.some(unpaid),
				after: { ...next, view: { ...next.view, bank: unpaid.view.bank } },
				action: Option.some({ seat: "A", kind: "roll", auto: false, partner: Option.none() }),
				version: 5,
			}),
		).toEqual([])
	})

	it("do not fly on a first view, or for a change the tab did not see happen", () => {
		const after = stageFor(rolled(rollGame, [2, 2]), "A")
		const common = { after, version: 5 }

		expect(
			flightsOf({
				...common,
				before: Option.none(),
				action: Option.some({ seat: "A", kind: "roll", auto: false, partner: Option.none() }),
			}),
		).toEqual([])
		expect(
			flightsOf({
				...common,
				before: Option.some(stageFor(rollGame, "A")),
				action: Option.none(),
			}),
		).toEqual([])
	})
})

const placeFirst = (setup: Setup) => {
	const { progress } = projectSetup(setup)

	if (progress.kind === "complete") throw new Error("Setup ended early")

	const result = attemptPlacement({
		setup,
		attempt: {
			expected: progress.expected,
			seat: progress.seat,
			placement:
				progress.kind === "road"
					? { kind: "road", edge: Array.getUnsafe(progress.legalEdges, 0) }
					: { kind: "settlement", vertex: Array.getUnsafe(progress.legalVertices, 0) },
		},
	})

	if (result.kind !== "accepted") throw new Error(result.reason.kind)

	return result.setup
}

const setupStage = (setup: Setup): RoomSnapshot["stage"] => ({
	kind: "setup",
	viewer: "A",
	board: setup.board,
	view: projectPlacement({ setup, viewer: "A" }),
})

describe("the cards of a second settlement", () => {
	it("fly from the tiles round it as it is placed, and from no other placement", () => {
		let setup = createSetup({ board: rollGame.board, seatCount: 3, generation: 0 })
		const flown: Array<ReadonlyArray<Flight>> = []

		for (let step = 0; step < 11; step++) {
			const next = placeFirst(setup)

			flown.push(
				flightsOf({
					before: Option.some(setupStage(setup)),
					after: setupStage(next),
					action: Option.none(),
					version: step,
				}),
			)

			const standing = Array.map(projectSetup(setup).settlements, ({ vertex }) => vertex)
			const flights = Array.getUnsafe(flown, step)

			if (flights.length > 0) {
				const { vertex } = Option.getOrThrow(
					Array.findFirst(projectSetup(next).settlements, item => !standing.includes(item.vertex)),
				)

				for (const { from } of flights)
					expect(
						Array.some(
							next.board.hexes,
							hex => from.kind === "hex" && hex.id === from.hex && hex.vertices.includes(vertex),
						),
					).toBe(true)
			}

			setup = next
		}

		// Two rounds of a settlement and a road each: only the second round's settlements pay.
		expect(Array.map(flown, flights => flights.length > 0)).toEqual([
			...Array.makeBy(6, () => false),
			true,
			false,
			true,
			false,
			true,
		])
	})
})
