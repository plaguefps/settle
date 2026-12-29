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
	type CardVector,
	type Dice,
	type PlayerTurn,
	type SeatId,
	type Setup,
	TheftIndex,
	type TradeAnswer,
	type TurnAttempt,
} from "@settle/game-engine"
import { Array, Equal, Option, Order, Record, Result, String as Str } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { developmentGame } from "../../test/fixtures/development-fixture"
import { completedSetup, purchaseGame } from "../../test/fixtures/game-fixture"
import {
	discardGame,
	frameOf,
	offerGame,
	robberGame,
	rollGame,
	victimGame,
} from "../../test/fixtures/room-fixture"
import { victoryGame, winningRoadPurchase } from "../../test/fixtures/victory-fixture"
import { soundCatalog, SoundId, type SpriteSlice } from "./catalog"
import { cuesForChange } from "./cues"
import { measured } from "./measured"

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

const viewOf = (game: Game, viewer: SeatId) => projectFor({ game, viewer })

const turnOf = <Kind extends PlayerTurn["kind"]>(game: Game, viewer: SeatId, kind: Kind) => {
	const { turn } = viewOf(game, viewer)

	const isWanted = (turn: PlayerTurn): turn is Extract<PlayerTurn, { kind: Kind }> =>
		turn.kind === kind

	// A fixture in another phase must abort the test.
	if (!isWanted(turn)) throw new Error(`Expected ${kind}, not ${turn.kind}`)

	return turn
}

type HeardInput = {
	readonly from: Game
	readonly to: Game
	readonly viewer: SeatId
	/** Who made the one move between them, unless the tab skipped some. */
	readonly move: readonly [SeatId, LastAction["kind"]] | "unseen"
}

const heard = ({ from, to, viewer, move }: HeardInput) =>
	cuesForChange({
		before: Option.some(playing(from, viewer)),
		after: playing(to, viewer),
		action:
			move === "unseen"
				? Option.none()
				: Option.some({
						seat: move[0],
						kind: move[1],
						auto: false,
						partner: Option.none(),
						resource: Option.none(),
						exchange: Option.none(),
					}),
	})

const offered = offerGame()

const answer = (response: TradeAnswer) =>
	applied(offered, {
		...turnOf(offered, "B", "responding").decline,
		response,
	})

const countered = answer({
	kind: "countered",
	terms: {
		give: { lumber: 0, wool: 0, grain: 0, brick: 2, ore: 0 },
		receive: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 },
	},
})

/** Seat A's hand is rich, and it is A's turn, after the roll. */
const buying = purchaseGame()

describe("sound catalog", () => {
	it("names the files that the generator made, and no others", () => {
		const made = Array.map(Record.keys(import.meta.glob("../../../../public/sounds/*")), path =>
			Str.replace("../../../../public", "")(path),
		)

		const named = Array.map(SoundId.literals, id => soundCatalog[id].src)

		expect(Array.sort(named, Order.String)).toEqual(Array.sort(made, Order.String))
	})

	it("lets each piece be heard at the moment it hits the board", () => {
		for (const id of ["road-built", "settlement-built", "city-built"] as const)
			expect(soundCatalog[id].after + measured[id].contact).toBe(255)
	})

	it("has takes that do not overlap for the sounds heard most", () => {
		for (const id of [
			"road-built",
			"settlement-built",
			"city-built",
			"dice-roll",
			"card-landed",
		] as const) {
			const slices: ReadonlyArray<SpriteSlice> = measured[id].slices

			expect(slices.length).toBeGreaterThan(2)
			Array.reduce(slices, 0, (end, { start, duration }) => {
				expect(start).toBeGreaterThan(end)

				return start + duration
			})
		}
	})
})

describe("cuesForChange", () => {
	it("stays silent on initial load and in the lobby", () => {
		expect(
			cuesForChange({
				before: Option.none(),
				after: playing(rollGame, "A"),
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

	it("opens the game, and sounds each piece and turn of setup", () => {
		const { placements, board } = completedSetup(3)
		const initial = createSetup({ board, seatCount: 3, generation: 0 })

		const between = (before: RoomStage, after: RoomStage) =>
			cuesForChange({ before: Option.some(before), after, action: Option.none() })

		const place = (setup: Setup, index: number) => {
			const { progress } = projectPlacement({ setup, viewer: "A" })

			// A fixture in another phase must abort the test.
			if (progress.kind !== "settlement" && progress.kind !== "road")
				throw new Error("Expected a placement")

			const placed = attemptPlacement({
				setup,
				attempt: {
					expected: progress.expected,
					seat: "A",
					placement: Array.getUnsafe(placements, index),
				},
			})

			// A rejected fixture action must abort the test.
			if (placed.kind !== "accepted") throw new Error(placed.reason.kind)

			return placed.setup
		}

		expect(between(lobbyOf("A"), placing(initial, "A"))).toEqual(["game-started", "your-turn"])
		expect(between(lobbyOf("B"), placing(initial, "B"))).toEqual(["game-started"])

		const settled = place(initial, 0)

		expect(between(placing(initial, "A"), placing(settled, "A"))).toEqual(["settlement-built"])

		const roaded = place(settled, 1)

		expect(between(placing(settled, "A"), placing(roaded, "A"))).toEqual(["road-built"])
		expect(between(placing(settled, "B"), placing(roaded, "B"))).toEqual([
			"road-built",
			"your-turn",
		])
	})

	it("gives each piece its own sound, whether or not the tab saw the move", () => {
		for (const kind of ["road", "city"] as const) {
			const build = Option.getOrThrow(
				Array.findFirst(
					turnOf(buying, "A", "actions").builds,
					({ target }) => target.kind === kind,
				),
			)

			const to = applied(buying, build)

			expect(heard({ from: buying, to, viewer: "A", move: ["A", "build"] })).toEqual([
				`${kind}-built`,
			])
			expect(heard({ from: buying, to, viewer: "B", move: "unseen" })).toEqual([`${kind}-built`])
		}

		const after = playing(buying, "A")

		if (after.kind !== "playing") throw new Error("Expected playing view")

		expect(
			cuesForChange({
				before: Option.some({
					...after,
					view: { ...after.view, buildings: Array.drop(after.view.buildings, 1) },
				}),
				after,
				action: Option.none(),
			}),
		).toEqual(["settlement-built"])
	})

	it("sounds a free road as any other", () => {
		const held = developmentGame({ card: "road-building", beforeRoll: false })

		const from = applied(
			held,
			Option.getOrThrow(
				Array.findFirst(
					turnOf(held, "A", "actions").plays,
					({ kind }) => kind === "play-road-building",
				),
			),
		)

		const to = applied(from, Option.getOrThrow(Array.head(turnOf(from, "A", "free-roads").roads)))

		expect(heard({ from, to, viewer: "A", move: ["A", "free-road"] })).toEqual(["road-built"])
	})

	it("rolls the dice, and brings the robber out on a seven", () => {
		const { roll } = turnOf(rollGame, "A", "awaiting-roll")
		const move = ["A", "roll"] as const

		expect(
			heard({
				from: rollGame,
				to: applied(rollGame, roll, Option.some([3, 5])),
				viewer: "A",
				move,
			}),
		).toEqual(["dice-roll"])

		expect(
			heard({
				from: rollGame,
				to: applied(rollGame, roll, Option.some([3, 4])),
				viewer: "A",
				move,
			}),
		).toEqual(["dice-roll", "robber-out"])
	})

	it("calls on a player who must discard after a seven", () => {
		const waiting = Game.make({ ...rollGame, seats: discardGame().seats })

		const to = applied(waiting, turnOf(waiting, "A", "awaiting-roll").roll, Option.some([3, 4]))

		const move = ["A", "roll"] as const

		expect(heard({ from: waiting, to, viewer: "B", move })).toEqual(["dice-roll", "your-turn"])
		expect(heard({ from: waiting, to, viewer: "A", move })).toEqual(["dice-roll", "robber-out"])
	})

	it("sounds a discard, and the last one hands the robber to its player", () => {
		const both = discardGame()

		const discard = (game: Game, seat: SeatId, cards: CardVector) =>
			applied(game, {
				kind: "discard",
				expected: turnOf(game, seat, "discarding").expected,
				cards,
			})

		const one = discard(both, "B", { lumber: 2, wool: 2, grain: 1, brick: 0, ore: 0 })
		const none = discard(one, "C", { lumber: 2, wool: 2, grain: 0, brick: 0, ore: 0 })

		expect(heard({ from: both, to: one, viewer: "A", move: ["B", "discard"] })).toEqual([
			"card-discarded",
		])
		expect(heard({ from: one, to: none, viewer: "A", move: ["C", "discard"] })).toEqual([
			"card-discarded",
			"your-turn",
		])
	})

	it("moves the robber, and tells a theft from a move that took nothing", () => {
		const from = robberGame()

		const handsOf = (game: Game) => Array.map(viewOf(game, "A").seats, ({ handCount }) => handCount)

		const [quiet, robbed] = Array.partition(
			Array.map(turnOf(from, "A", "moving-robber").moves, move => applied(from, move)),
			to => (Equal.equals(handsOf(from), handsOf(to)) ? Result.succeed(to) : Result.fail(to)),
		)

		const nothing = Option.getOrThrow(Array.head(quiet))
		const move = ["A", "move-robber"] as const

		expect(heard({ from, to: nothing, viewer: "A", move })).toEqual(["robber-moved"])
		expect(heard({ from, to: nothing, viewer: "B", move: "unseen" })).toEqual(["robber-moved"])

		// With one player to rob, the move and the theft are one.
		expect(heard({ from, to: Option.getOrThrow(Array.head(robbed)), viewer: "C", move })).toEqual([
			"robber-moved",
			"card-stolen",
		])

		const choosing = victimGame()

		const stolen = applied(
			choosing,
			Option.getOrThrow(Array.head(turnOf(choosing, "A", "choosing-victim").choices)),
		)

		expect(
			heard({ from: choosing, to: stolen, viewer: "C", move: ["A", "choose-victim"] }),
		).toEqual(["card-stolen"])
	})

	it("buys a development card", () => {
		const to = applied(buying, Option.getOrThrow(turnOf(buying, "A", "actions").buy))

		expect(heard({ from: buying, to, viewer: "B", move: ["A", "buy-development"] })).toEqual([
			"development-bought",
		])
	})

	it("gives each development card its own sound, a Knight's before the roll and after it", () => {
		for (const [card, beforeRoll] of [
			["knight", true],
			["knight", false],
			["road-building", false],
			["year-of-plenty", false],
			["monopoly", false],
		] as const) {
			const from = developmentGame({ card, beforeRoll })
			const { turn } = viewOf(from, "A")

			// A fixture in another phase must abort the test.
			if (turn.kind !== "awaiting-roll" && turn.kind !== "actions")
				throw new Error("Expected a turn that can play a card")

			const play = Option.getOrThrow(
				Array.findFirst(turn.plays, ({ kind }) => kind === `play-${card}`),
			)

			expect(heard({ from, to: applied(from, play), viewer: "A", move: ["A", play.kind] })).toEqual(
				[`${card}-played`],
			)
		}
	})

	it("brings the robber out for a tab that did not see the Knight", () => {
		const from = developmentGame({ card: "knight", beforeRoll: true })

		const knight = Option.getOrThrow(
			Array.findFirst(
				turnOf(from, "A", "awaiting-roll").plays,
				({ kind }) => kind === "play-knight",
			),
		)

		expect(heard({ from, to: applied(from, knight), viewer: "B", move: "unseen" })).toEqual([
			"robber-out",
		])
	})

	it("calls the players an offer asks, and only tells the one who made it", () => {
		const from = Game.make({ ...buying, seats: offered.seats })
		const move = ["A", "propose-trade"] as const

		expect(heard({ from, to: offered, viewer: "B", move })).toEqual(["trade-offered"])
		expect(heard({ from, to: offered, viewer: "C", move })).toEqual(["trade-offered"])
		expect(heard({ from, to: offered, viewer: "A", move })).toEqual(["trade-proposed"])
		expect(heard({ from, to: offered, viewer: "B", move: "unseen" })).toEqual(["trade-offered"])

		// Another offer in its place asks again.
		const replaced = applied(countered, {
			kind: "propose-trade",
			expected: Option.getOrThrow(turnOf(countered, "A", "offering").replace),
			terms: {
				give: { lumber: 1, wool: 0, grain: 0, brick: 0, ore: 0 },
				receive: { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 1 },
			},
		})

		expect(heard({ from: countered, to: replaced, viewer: "B", move })).toEqual(["trade-offered"])
	})

	it("tells the answers to an offer apart, with no call to the player whose turn it is anyway", () => {
		for (const viewer of ["A", "B", "C"] as const) {
			const move = ["B", "respond-trade"] as const

			for (const [to, cue] of [
				[answer({ kind: "accepted" }), "trade-accepted"],
				[answer({ kind: "declined" }), "trade-declined"],
				[countered, "trade-countered"],
			] as const)
				expect(heard({ from: offered, to, viewer, move })).toEqual([cue])
		}

		// The last seat to decline takes the offer off the table.
		const one = answer({ kind: "declined" })
		const none = applied(one, turnOf(one, "C", "responding").decline)

		expect(heard({ from: one, to: none, viewer: "A", move: ["C", "respond-trade"] })).toEqual([
			"trade-declined",
		])
	})

	it("tells an offer that was taken back from one that was completed", () => {
		const { close } = turnOf(offered, "A", "offering")

		for (const viewer of ["A", "B"] as const)
			expect(
				heard({ from: offered, to: applied(offered, close), viewer, move: ["A", "close-trade"] }),
			).toEqual(["trade-closed"])

		const accepted = answer({ kind: "accepted" })

		const to = applied(
			accepted,
			Option.getOrThrow(Array.head(turnOf(accepted, "A", "offering").confirmations)),
		)

		expect(heard({ from: accepted, to, viewer: "B", move: ["A", "confirm-trade"] })).toEqual([
			"trade-completed",
		])
	})

	it("trades with the bank", () => {
		const to = applied(
			buying,
			Option.getOrThrow(Array.head(turnOf(buying, "A", "actions").maritime)),
		)

		expect(heard({ from: buying, to, viewer: "A", move: ["A", "maritime"] })).toEqual([
			"bank-traded",
		])
	})

	it("ends a turn for the table, and starts it for the next player", () => {
		const to = applied(buying, turnOf(buying, "A", "actions").endTurn)
		const move = ["A", "end-turn"] as const

		expect(heard({ from: buying, to, viewer: "A", move })).toEqual(["turn-ended"])
		expect(heard({ from: buying, to, viewer: "C", move })).toEqual(["turn-ended"])
		expect(heard({ from: buying, to, viewer: "B", move })).toEqual(["your-turn"])
	})

	it("celebrates an award", () => {
		const before = playing(buying, "B")

		if (before.kind !== "playing") throw new Error("Expected playing view")

		for (const award of ["longestRoad", "largestArmy"] as const)
			expect(
				cuesForChange({
					before: Option.some(before),
					after: {
						...before,
						view: {
							...before.view,
							seats: Array.map(before.view.seats, seat =>
								seat.id === "A" ? { ...seat, [award]: true } : seat,
							),
						},
					},
					action: Option.none(),
				}),
			).toEqual(["award-earned"])
	})

	it("celebrates the win alone, though its road brought an award too", () => {
		expect(
			heard({
				from: winningRoadPurchase().game,
				to: victoryGame(),
				viewer: "A",
				move: ["A", "build"],
			}),
		).toEqual(["road-built", "game-won"])
	})
})
