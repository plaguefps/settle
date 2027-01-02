import type { LastAction, RoomStage } from "@settle/protocol"
import {
	attemptPlacement,
	attemptTurn,
	createSetup,
	Game,
	projectDraw,
	projectFor,
	projectPlacement,
	resolveRoll,
	resolveTheft,
	type Dice,
	type SeatId,
	type Setup,
	TheftIndex,
	type TurnAttempt,
} from "@settle/game-engine"
import { Array, Option } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { developmentGame } from "../../test/fixtures/development-fixture"
import { completedSetup, purchaseGame } from "../../test/fixtures/game-fixture"
import { frameOf, offerGame, robberGame, rollGame } from "../../test/fixtures/room-fixture"
import { victoryGame, winningRoadPurchase } from "../../test/fixtures/victory-fixture"
import { soundCatalog, SoundId } from "./catalog"
import { cuesForChange } from "./cues"

const playing = (game: Game, viewer: SeatId): RoomStage =>
	frameOf({ game, viewer, version: 5 }).stage

const placing = (setup: Setup, viewer: SeatId): RoomStage => ({
	kind: "setup",
	viewer,
	board: setup.board,
	view: projectPlacement({ setup, viewer }),
})

const lobbyOf = (viewer: SeatId): RoomStage => ({
	kind: "lobby",
	viewer,
	host: "A",
	board: rollGame.board,
	seats: [
		{ id: "A", claimed: true },
		{ id: "B", claimed: true },
		{ id: "C", claimed: true },
		{ id: "D", claimed: false },
	],
})

const applied = (game: Game, attempt: TurnAttempt, dice: Option.Option<Dice> = Option.none()) => {
	const result = attemptTurn({ game, attempt })

	// A rejected fixture action must abort the test.
	if (result.kind !== "accepted") throw new Error(result.reason.kind)
	const draw = projectDraw({ game: result.game })

	if (Option.isNone(draw)) return result.game

	if (draw.value.kind === "roll-pending") {
		const rolled = resolveRoll({
			game: result.game,
			request: draw.value.request,
			dice: Option.getOrThrow(dice),
		})

		// The draw answers its own pending request.
		if (rolled.kind !== "accepted") throw new Error(rolled.reason.kind)

		return rolled.game
	}

	if (draw.value.kind === "theft-pending") {
		const stolen = resolveTheft({
			game: result.game,
			request: draw.value.request,
			cardIndex: TheftIndex.make(0),
		})

		// The draw answers its own pending request.
		if (stolen.kind !== "accepted") throw new Error(stolen.reason.kind)

		return stolen.game
	}

	return result.game
}

describe("sound catalog", () => {
	it("registers all 13 sounds and 9 measured dice-roll sprite slices", () => {
		expect(SoundId.literals).toHaveLength(13)

		for (const id of SoundId.literals) {
			const spec = soundCatalog[id]

			expect(spec.src).toMatch(/^\/sounds\/[a-z_]+\.mp3$/)
		}

		const dice = soundCatalog["dice-roll"]

		expect(dice.kind).toBe("sprite")

		if (dice.kind === "sprite") {
			expect(dice.slices).toHaveLength(9)

			for (const slice of dice.slices) {
				expect(slice.start).toBeGreaterThanOrEqual(0)
				expect(slice.duration).toBeGreaterThan(0)
			}
		}
	})
})

describe("cuesForChange", () => {
	it("stays silent on initial load and in the lobby", () => {
		const first = playing(rollGame, "A")

		expect(
			cuesForChange({
				before: Option.none(),
				after: first,
				action: Option.none(),
			}),
		).toEqual([])

		expect(
			cuesForChange({
				before: Option.some(lobbyOf("A")),
				after: lobbyOf("A"),
				action: Option.none(),
			}),
		).toEqual([])
	})

	it("cues your-turn when starting placement for seat A, and building/road cues during setup", () => {
		const { placements, board } = completedSetup(3)
		const initial = createSetup({ board, seatCount: 3, generation: 0 })

		expect(
			cuesForChange({
				before: Option.some(lobbyOf("A")),
				after: placing(initial, "A"),
				action: Option.none(),
			}),
		).toEqual(["your-turn"])

		expect(
			cuesForChange({
				before: Option.some(lobbyOf("B")),
				after: placing(initial, "B"),
				action: Option.none(),
			}),
		).toEqual([])

		// Seat A places its first settlement.
		const settlementPlacement = Array.getUnsafe(placements, 0)
		const p0 = projectPlacement({ setup: initial, viewer: "A" }).progress

		if (p0.kind !== "settlement") throw new Error("Expected settlement step")

		const afterSettlement = attemptPlacement({
			setup: initial,
			attempt: { expected: p0.expected, seat: "A", placement: settlementPlacement },
		})

		if (afterSettlement.kind !== "accepted") throw new Error(afterSettlement.reason.kind)

		expect(
			cuesForChange({
				before: Option.some(placing(initial, "A")),
				after: placing(afterSettlement.setup, "A"),
				action: Option.none(),
			}),
		).toEqual(["building-built"])

		// Seat A places its first road, handing the next turn to seat B.
		const roadPlacement = Array.getUnsafe(placements, 1)
		const p1 = projectPlacement({ setup: afterSettlement.setup, viewer: "A" }).progress

		if (p1.kind !== "road") throw new Error("Expected road step")

		const afterRoad = attemptPlacement({
			setup: afterSettlement.setup,
			attempt: { expected: p1.expected, seat: "A", placement: roadPlacement },
		})

		if (afterRoad.kind !== "accepted") throw new Error(afterRoad.reason.kind)

		expect(
			cuesForChange({
				before: Option.some(placing(afterSettlement.setup, "A")),
				after: placing(afterRoad.setup, "A"),
				action: Option.none(),
			}),
		).toEqual(["road-built"])

		expect(
			cuesForChange({
				before: Option.some(placing(afterSettlement.setup, "B")),
				after: placing(afterRoad.setup, "B"),
				action: Option.none(),
			}),
		).toEqual(["road-built", "your-turn"])
	})

	it("cues building-built for settlements and cities, and road-built for normal and free roads", () => {
		const game = purchaseGame()
		const turn = projectFor({ game, viewer: "A" }).turn

		if (turn.kind !== "actions") throw new Error("Expected actions")

		for (const kind of ["city", "road"] as const) {
			const build = Option.getOrThrow(
				Array.findFirst(turn.builds, attempt => attempt.target.kind === kind),
			)

			const next = applied(game, build)

			expect(
				cuesForChange({
					before: Option.some(playing(game, "A")),
					after: playing(next, "A"),
					action: Option.some({
						seat: "A",
						kind: "build",
						auto: false,
						partner: Option.none(),
						resource: Option.none(),
						exchange: Option.none(),
					}),
				}),
			).toEqual([kind === "road" ? "road-built" : "building-built"])
		}

		// Build a road first so a legal settlement vertex opens, then build a settlement.
		const roadBuild = Option.getOrThrow(
			Array.findFirst(turn.builds, attempt => attempt.target.kind === "road"),
		)

		const withRoad = applied(game, roadBuild)
		const turnAfterRoad = projectFor({ game: withRoad, viewer: "A" }).turn

		if (turnAfterRoad.kind !== "actions") throw new Error("Expected actions")

		const settlementBuild = Array.findFirst(
			turnAfterRoad.builds,
			attempt => attempt.target.kind === "settlement",
		)

		if (Option.isSome(settlementBuild)) {
			const next = applied(withRoad, settlementBuild.value)

			expect(
				cuesForChange({
					before: Option.some(playing(withRoad, "A")),
					after: playing(next, "A"),
					action: Option.some({
						seat: "A",
						kind: "build",
						auto: false,
						partner: Option.none(),
						resource: Option.none(),
						exchange: Option.none(),
					}),
				}),
			).toEqual(["building-built"])
		}

		// Free road from Road Building card.
		const rbGame = developmentGame({ card: "road-building", beforeRoll: false })
		const rbTurn = projectFor({ game: rbGame, viewer: "A" }).turn

		if (rbTurn.kind !== "actions") throw new Error("Expected actions")

		const playRb = Option.getOrThrow(
			Array.findFirst(rbTurn.plays, play => play.kind === "play-road-building"),
		)

		const placingFree = applied(rbGame, playRb)
		const freeTurn = projectFor({ game: placingFree, viewer: "A" }).turn

		if (freeTurn.kind !== "free-roads") throw new Error("Expected free-roads")
		const freeRoad = Option.getOrThrow(Array.head(freeTurn.roads))
		const afterFree = applied(placingFree, freeRoad)

		expect(
			cuesForChange({
				before: Option.some(playing(placingFree, "A")),
				after: playing(afterFree, "A"),
				action: Option.some({
					seat: "A",
					kind: "free-road",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["road-built"])
	})

	it("cues dice-roll for ordinary rolls and dice-roll + robber on a seven", () => {
		const turn = projectFor({ game: rollGame, viewer: "A" }).turn

		if (turn.kind !== "awaiting-roll") throw new Error("Expected awaiting-roll")

		const normal = applied(rollGame, turn.roll, Option.some([3, 5]))

		expect(
			cuesForChange({
				before: Option.some(playing(rollGame, "A")),
				after: playing(normal, "A"),
				action: Option.some({
					seat: "A",
					kind: "roll",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["dice-roll"])

		const seven = applied(rollGame, turn.roll, Option.some([3, 4]))

		expect(
			cuesForChange({
				before: Option.some(playing(rollGame, "A")),
				after: playing(seven, "A"),
				action: Option.some({
					seat: "A",
					kind: "roll",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["dice-roll", "robber"])
	})

	it("cues the robber when a Knight brings it out, before the roll and after it", () => {
		for (const beforeRoll of [true, false]) {
			const game = developmentGame({ card: "knight", beforeRoll })
			const { turn } = projectFor({ game, viewer: "A" })

			if (turn.kind !== "awaiting-roll" && turn.kind !== "actions")
				throw new Error("Expected a turn that can play a card")

			const knight = Option.getOrThrow(
				Array.findFirst(turn.plays, ({ kind }) => kind === "play-knight"),
			)

			const next = applied(game, knight)

			expect(
				cuesForChange({
					before: Option.some(playing(game, "A")),
					after: playing(next, "A"),
					action: Option.some({
						seat: "A",
						kind: "play-knight",
						auto: false,
						partner: Option.none(),
						resource: Option.none(),
						exchange: Option.none(),
					}),
				}),
			).toEqual(["robber"])
		}
	})

	it("cues move-robber when the robber hex changes", () => {
		const game = robberGame()
		const turn = projectFor({ game, viewer: "A" }).turn

		if (turn.kind !== "moving-robber") throw new Error("Expected moving-robber")
		const move = Option.getOrThrow(Array.head(turn.moves))
		const next = applied(game, move)

		expect(
			cuesForChange({
				before: Option.some(playing(game, "A")),
				after: playing(next, "A"),
				action: Option.some({
					seat: "A",
					kind: "move-robber",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["move-robber"])
	})

	it("cues trade-offered on new, replaced, and countered offers without double-triggering your-turn on respondents", () => {
		const base = purchaseGame()

		const rich = Game.make({
			...base,
			seats: Array.map(base.seats, seat =>
				seat.id === "B"
					? { ...seat, hand: { lumber: 1, wool: 1, grain: 1, brick: 1, ore: 1 } }
					: seat,
			),
		})

		const offered = offerGame()

		// For seat B and seat C (respondents): turn becomes "responding", so only "trade-offered", NOT "your-turn".
		expect(
			cuesForChange({
				before: Option.some(playing(rich, "B")),
				after: playing(offered, "B"),
				action: Option.some({
					seat: "A",
					kind: "propose-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["trade-offered"])

		expect(
			cuesForChange({
				before: Option.some(playing(rich, "C")),
				after: playing(offered, "C"),
				action: Option.some({
					seat: "A",
					kind: "propose-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["trade-offered"])

		// When B counters, trade-offered plays; for offeror A, confirmations go 0 -> 1 so your-turn also cues.
		const turnB = projectFor({ game: offered, viewer: "B" }).turn

		if (turnB.kind !== "responding") throw new Error("Expected responding")

		const countered = applied(offered, {
			kind: "respond-trade",
			expected: Option.getOrThrow(turnB.counter),
			response: {
				kind: "countered",
				terms: {
					give: { lumber: 0, wool: 0, grain: 0, brick: 2, ore: 0 },
					receive: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 },
				},
			},
		})

		expect(
			cuesForChange({
				before: Option.some(playing(offered, "C")),
				after: playing(countered, "C"),
				action: Option.some({
					seat: "B",
					kind: "respond-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["trade-offered"])

		expect(
			cuesForChange({
				before: Option.some(playing(offered, "A")),
				after: playing(countered, "A"),
				action: Option.some({
					seat: "B",
					kind: "respond-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["trade-offered", "your-turn"])

		// When A replaces the open offer, trade-offered plays again.
		const turnA = projectFor({ game: countered, viewer: "A" }).turn

		if (turnA.kind !== "offering") throw new Error("Expected offering")

		const replaced = applied(countered, {
			kind: "propose-trade",
			expected: Option.getOrThrow(turnA.replace),
			terms: {
				give: { lumber: 1, wool: 0, grain: 0, brick: 0, ore: 0 },
				receive: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 },
			},
		})

		expect(
			cuesForChange({
				before: Option.some(playing(countered, "B")),
				after: playing(replaced, "B"),
				action: Option.some({
					seat: "A",
					kind: "propose-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["trade-offered"])
	})

	it("cues nothing for an offer from a player this seat blocks", () => {
		const offered = playing(offerGame(), "B")

		// The room keeps the offer on the table, and asks nothing of this seat.
		if (offered.kind !== "playing") throw new Error("Expected play")

		expect(
			cuesForChange({
				before: Option.some(playing(purchaseGame(), "B")),
				after: { ...offered, view: { ...offered.view, turn: { kind: "none" } } },
				action: Option.none(),
			}),
		).toEqual([])
	})

	it("cues trade-completed for confirmed table trades and maritime exchanges", () => {
		const offered = offerGame()
		const turnB = projectFor({ game: offered, viewer: "B" }).turn

		if (turnB.kind !== "responding") throw new Error("Expected responding")
		const accepted = applied(offered, Option.getOrThrow(turnB.accept))

		// Accepting an open offer does not complete the trade yet; offeror gets your-turn.
		expect(
			cuesForChange({
				before: Option.some(playing(offered, "B")),
				after: playing(accepted, "B"),
				action: Option.some({
					seat: "B",
					kind: "respond-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual([])

		expect(
			cuesForChange({
				before: Option.some(playing(offered, "A")),
				after: playing(accepted, "A"),
				action: Option.some({
					seat: "B",
					kind: "respond-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["your-turn"])

		const turnA = projectFor({ game: accepted, viewer: "A" }).turn

		if (turnA.kind !== "offering") throw new Error("Expected offering")
		const confirmed = applied(accepted, Option.getOrThrow(Array.head(turnA.confirmations)))

		expect(
			cuesForChange({
				before: Option.some(playing(accepted, "B")),
				after: playing(confirmed, "B"),
				action: Option.some({
					seat: "A",
					kind: "confirm-trade",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["trade-completed"])

		// Maritime exchange.
		const game = purchaseGame()
		const actionsA = projectFor({ game, viewer: "A" }).turn

		if (actionsA.kind !== "actions") throw new Error("Expected actions")
		const maritime = Option.getOrThrow(Array.head(actionsA.maritime))
		const afterMaritime = applied(game, maritime)

		expect(
			cuesForChange({
				before: Option.some(playing(game, "A")),
				after: playing(afterMaritime, "A"),
				action: Option.some({
					seat: "A",
					kind: "maritime",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["trade-completed"])
	})

	it("cues bonus-earned when a seat gains longestRoad, largestArmy, or wins", () => {
		const beforeView = playing(purchaseGame(), "B")

		if (beforeView.kind !== "playing") throw new Error("Expected playing view")

		const withRoadAward: RoomStage = {
			...beforeView,
			view: {
				...beforeView.view,
				seats: Array.map(beforeView.view.seats, seat =>
					seat.id === "A" ? { ...seat, longestRoad: true } : seat,
				),
			},
		}

		expect(
			cuesForChange({
				before: Option.some(beforeView),
				after: withRoadAward,
				action: Option.none(),
			}),
		).toEqual(["bonus-earned"])

		const withArmyAward: RoomStage = {
			...beforeView,
			view: {
				...beforeView.view,
				seats: Array.map(beforeView.view.seats, seat =>
					seat.id === "B" ? { ...seat, largestArmy: true } : seat,
				),
			},
		}

		expect(
			cuesForChange({
				before: Option.some(beforeView),
				after: withArmyAward,
				action: Option.none(),
			}),
		).toEqual(["bonus-earned"])

		const preWin = winningRoadPurchase()
		const won = victoryGame()

		const action: LastAction = {
			seat: "A",
			kind: "build",
			auto: false,
			partner: Option.none(),
			resource: Option.none(),
			exchange: Option.none(),
		}

		expect(
			cuesForChange({
				before: Option.some(playing(preWin.game, "A")),
				after: playing(won, "A"),
				action: Option.some(action),
			}),
		).toEqual(["road-built", "bonus-earned"])
	})

	it("cues your-turn when a normal turn passes to the viewer", () => {
		const game = purchaseGame()
		const turn = projectFor({ game, viewer: "A" }).turn

		if (turn.kind !== "actions") throw new Error("Expected actions")
		const next = applied(game, turn.endTurn)

		expect(
			cuesForChange({
				before: Option.some(playing(game, "B")),
				after: playing(next, "B"),
				action: Option.some({
					seat: "A",
					kind: "end-turn",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual(["your-turn"])

		expect(
			cuesForChange({
				before: Option.some(playing(game, "C")),
				after: playing(next, "C"),
				action: Option.some({
					seat: "A",
					kind: "end-turn",
					auto: false,
					partner: Option.none(),
					resource: Option.none(),
					exchange: Option.none(),
				}),
			}),
		).toEqual([])
	})
})
