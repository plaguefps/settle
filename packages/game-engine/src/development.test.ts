import { createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Result, Schema } from "effect"
import { describe, expect, it } from "vite-plus/test"
import {
	Game,
	GameRevision,
	type TurnAttempt,
	type TurnResult,
	type TurnToken,
	createSetup,
	projectSetup,
	attemptPlacement,
	startGame,
	standardDeck,
	resolveDevelopmentDeck,
	failDevelopmentDeck,
	attemptTurn,
	projectFor,
	projectDraw,
	type DevelopmentCard,
	resolveRoll,
	failTheft,
	resolveTheft,
	TheftIndex,
} from "./index"
import { actingView, developmentAttempts } from "./view-fixture"

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

// Abort the test if a fixture has no candidate to select.
const first = <T>(items: readonly T[]) => Option.getOrThrow(Array.head(items))

const token = (game: Game): TurnToken => ({
	generation: game.generation,
	revision: game.revision,
	seat: game.progress.turn.seat,
})

const accepted = (result: TurnResult): Game => {
	// A rejected fixture action must abort the test.
	if (result.kind !== "accepted") throw new Error(result.reason.kind)
	const game = result.game
	expect(Schema.is(Game)(game)).toBe(true)

	if (game.progress.kind === "running" || game.progress.kind === "finished") {
		const cards = [
			...game.progress.remaining,
			...Array.flatMap(game.seats, seat => [
				...seat.development.ready,
				...seat.development.new,
				...seat.development.played,
			]),
		]

		for (const kind of [
			"knight",
			"victory-point",
			"road-building",
			"year-of-plenty",
			"monopoly",
		] satisfies DevelopmentCard[])
			expect(Array.filter(cards, card => card === kind)).toHaveLength(
				Array.filter(standardDeck(), card => card === kind).length,
			)
	}

	return game
}

const apply = (game: Game, attempt: TurnAttempt) => accepted(attemptTurn({ game, attempt }))

const pendingFixture = (count: 3 | 4): Game => {
	let setup = createSetup({ board, seatCount: count, generation: 37 })

	for (;;) {
		const p = projectSetup(setup).progress

		// Abort the fixture if completed setup cannot start a game.
		if (p.kind === "complete") return Result.getOrThrow(startGame({ setup }))

		const result = attemptPlacement({
			setup,
			attempt: {
				expected: p.expected,
				seat: p.seat,
				placement:
					p.kind === "settlement"
						? { kind: "settlement", vertex: first(p.legalVertices) }
						: { kind: "road", edge: first(p.legalEdges) },
			},
		})

		// A rejected fixture action must abort the test.
		if (result.kind !== "accepted") throw new Error(result.reason.kind)
		setup = result.setup
	}
}

const initialize = (game: Game, deck = standardDeck()) => {
	// An unexpected game phase invalidates the fixture and must fail the test.
	if (game.progress.kind !== "deck-pending") throw new Error("Expected pending")

	return accepted(resolveDevelopmentDeck({ game, request: game.progress.request, deck }))
}

const fixture = (
	count: 3 | 4,
	ready: readonly DevelopmentCard[] = [],
	after = false,
	played: readonly (typeof import("./development").ActionCard.Type)[] = [],
) => {
	const game = initialize(pendingFixture(count))

	// An unexpected game phase invalidates the fixture and must fail the test.
	if (game.progress.kind !== "running") throw new Error("Expected running")
	const remaining = [...game.progress.remaining]

	for (const card of [...ready, ...played]) {
		const index = remaining.indexOf(card)

		// Abort the test when the fixture does not reach the required state.
		if (index < 0) throw new Error("Fixture exhausted")
		remaining.splice(index, 1)
	}

	return Game.make({
		...game,
		seats: Array.map(game.seats, seat => ({
			...seat,
			hand: {
				brick: 0,
				lumber: 0,
				wool: seat.id === "A" ? 5 : 0,
				grain: seat.id === "A" ? 5 : 0,
				ore: seat.id === "A" ? 5 : 0,
			},
			development: {
				ready: seat.id === "A" ? ready : [],
				new: [],
				played: seat.id === "A" ? played : [],
			},
		})),
		awards: { ...game.awards, largestArmy: played.length >= 3 ? Option.some("A") : Option.none() },
		progress: {
			...game.progress,
			remaining,
			turn: {
				...game.progress.turn,
				timing: after ? { kind: "after-roll", dice: [1, 1] } : { kind: "before-roll" },
			},
		},
	})
}

const rejected = (game: Game, attempt: TurnAttempt) => {
	const before = Schema.encodeSync(Game)(game)
	expect(attemptTurn({ game, attempt }).kind).toBe("rejected")
	expect(Schema.encodeSync(Game)(game)).toEqual(before)
}

const finishRobber = (source: Game): Game => {
	let game = source

	for (;;) {
		const turn = actingView(game).turn

		if (turn.kind === "moving-robber") game = apply(game, first(turn.moves))
		else if (turn.kind === "choosing-victim") game = apply(game, first(turn.choices))
		else {
			const draw = projectDraw({ game })

			if (Option.isNone(draw) || draw.value.kind !== "theft-pending") return game
			game = accepted(
				resolveTheft({ game, request: draw.value.request, cardIndex: TheftIndex.make(0) }),
			)
		}
	}
}

for (const count of [3, 4] as const)
	describe(`${count}-seat development engine`, () => {
		it("guards full deck identity, invalid data, failures, fresh retry and duplicate delivery", () => {
			const pending = pendingFixture(count)

			// An unexpected turn phase invalidates the fixture and must fail the test.
			if (pending.progress.kind !== "deck-pending") throw new Error("Expected pending")
			const request = pending.progress.request
			expect(projectDraw({ game: pending })).toEqual(Option.some({ kind: "deck-pending", request }))
			expect(
				resolveDevelopmentDeck({ game: pending, request, deck: standardDeck().slice(1) }).kind,
			).toBe("rejected")
			expect(
				resolveDevelopmentDeck({
					game: pending,
					request: { expected: { ...request.expected, generation: 38 } },
					deck: standardDeck(),
				}).kind,
			).toBe("rejected")
			const failed = accepted(failDevelopmentDeck({ game: pending, request }))
			expect(resolveDevelopmentDeck({ game: failed, request, deck: standardDeck() }).kind).toBe(
				"rejected",
			)
			const retry = apply(failed, { kind: "retry-deck", expected: token(failed) })

			// Abort the test when the fixture does not reach the required state.
			if (retry.progress.kind !== "deck-pending") throw new Error("Expected retry")
			expect(retry.progress.request).not.toEqual(request)
			const ready = initialize(retry)
			expect(
				resolveDevelopmentDeck({
					game: ready,
					request: retry.progress.request,
					deck: standardDeck(),
				}).kind,
			).toBe("rejected")
			expect(ready.revision).toBe(3)
		})
		it("buys the top card atomically, charges exact cost and promotes only at outgoing turn end", () => {
			let game = fixture(count, [], true)
			const before = first(game.seats)

			game = apply(game, { kind: "buy-development", expected: token(game) })
			expect(game.seats[0]?.hand).toEqual({ ...before.hand, wool: 4, grain: 4, ore: 4 })
			expect(game.seats[0]?.development.new).toEqual(["knight"])
			rejected(game, { kind: "play-knight", expected: token(game) })
			game = apply(game, { kind: "end-turn", expected: token(game) })
			expect(game.seats[0]?.development).toEqual({ ready: ["knight"], new: [], played: [] })
		})

		for (const after of [false, true]) {
			it(`spends Knight before robber work and resumes real ${after ? "after" : "before"}-roll timing`, () => {
				const source = fixture(count, ["knight"], after)
				const played = apply(source, { kind: "play-knight", expected: token(source) })
				expect(played.seats[0]?.development.played).toEqual(["knight"])
				expect(played.progress.turn.actionCardUsed).toBe(true)
				const done = finishRobber(played)
				expect(done.progress.turn).toEqual({ ...source.progress.turn, actionCardUsed: true })
				expect(actingView(done).turn.kind).toBe(after ? "actions" : "awaiting-roll")
				rejected(done, { kind: "play-knight", expected: token(done) })
			})

			for (const [kind, cards, extra] of [
				["play-knight", ["knight"], 4],
				["play-road-building", ["road-building"], 3],
				["play-monopoly", ["monopoly"], 1],
				["play-year-of-plenty", ["year-of-plenty"], 1],
			] as const)
				it(`requires exact ${kind} capacity at ${after ? "after" : "before"} roll`, () => {
					const source = fixture(count, cards, after)
					const needed = extra + (after ? 1 : count + 8)

					for (const offset of [needed - 1, needed]) {
						const game = Game.make({
							...source,
							revision: GameRevision.make(Number.MAX_SAFE_INTEGER - offset),
						})

						const attempt =
							kind === "play-monopoly"
								? { kind, expected: token(game), resource: "brick" as const }
								: kind === "play-year-of-plenty"
									? {
											kind,
											expected: token(game),
											cards: { brick: 2, lumber: 0, wool: 0, grain: 0, ore: 0 },
										}
									: { kind, expected: token(game) }

						const result = attemptTurn({ game, attempt })
						expect(result.kind).toBe(offset === needed ? "accepted" : "rejected")

						if (result.kind === "accepted") accepted(result)
					}
				})
		}

		it("places recomputed free roads without materials and rejects paid builds", () => {
			const source = fixture(count, ["road-building"])
			let game = apply(source, { kind: "play-road-building", expected: token(source) })

			for (let i = 0; i < 2; i++) {
				const turn = actingView(game).turn

				// An unexpected turn phase invalidates the fixture and must fail the test.
				if (turn.kind !== "free-roads") throw new Error("Expected free road")
				const road = first(turn.roads)
				rejected(game, {
					kind: "build",
					expected: token(game),
					target: { kind: "road", edge: road.edge },
				})
				const before = game
				game = apply(game, road)
				expect(game.roads).toHaveLength(before.roads.length + 1)
				expect(Array.map(game.seats, seat => seat.hand)).toEqual(
					Array.map(before.seats, seat => seat.hand),
				)
				rejected(game, road)
			}

			expect(actingView(game).turn.kind).toBe("awaiting-roll")
		})
		it("takes strict duplicate-resource Plenty atomically and Monopoly permits zero yield", () => {
			const source = fixture(count, ["year-of-plenty", "monopoly"], true)
			rejected(source, {
				kind: "play-year-of-plenty",
				expected: token(source),
				cards: { brick: 1, lumber: 0, wool: 0, grain: 0, ore: 0 },
			})

			const game = apply(source, {
				kind: "play-year-of-plenty",
				expected: token(source),
				cards: { brick: 2, lumber: 0, wool: 0, grain: 0, ore: 0 },
			})

			expect(game.seats[0]?.hand.brick).toBe(2)
			rejected(game, { kind: "play-monopoly", expected: token(game), resource: "brick" })
			const zero = fixture(count, ["monopoly"])
			const done = apply(zero, { kind: "play-monopoly", expected: token(zero), resource: "brick" })
			expect(Array.map(done.seats, seat => seat.hand)).toEqual(
				Array.map(zero.seats, seat => seat.hand),
			)
		})
		it("transfers all opponents chosen resources and exposes only deliberate local kinds", () => {
			const base = fixture(count, ["monopoly", "victory-point"])

			const game = Game.make({
				...base,
				seats: Array.map(base.seats, seat => ({
					...seat,
					hand: { ...seat.hand, brick: seat.id === "A" ? 0 : 3 },
				})),
			})

			const local = projectFor({ game, viewer: "A" })
			expect(local.own.development.ready).toEqual(["monopoly", "victory-point"])

			for (const attempt of developmentAttempts(local).plays)
				accepted(attemptTurn({ game, attempt }))
			const other = projectFor({ game, viewer: "B" })
			expect(developmentAttempts(other).plays).toEqual([])
			expect(other.own.development).toEqual({ ready: [], new: [] })
			const view = actingView(game)
			expect(view.seats[0]?.points).toBe(2)
			expect(view.seats[0]).not.toHaveProperty("development")
			expect(view).not.toHaveProperty("remaining")
			const done = apply(game, { kind: "play-monopoly", expected: token(game), resource: "brick" })
			expect(done.seats[0]?.hand.brick).toBe((count - 1) * 3)
			expect(Array.every(done.seats.slice(1), seat => seat.hand.brick === 0)).toBe(true)
		})
		it("wins on third Knight before robber work and on newly bought hidden VP", () => {
			for (const buy of [false, true]) {
				const base = fixture(
					count,
					buy
						? ["victory-point", "victory-point", "victory-point"]
						: ["knight", "victory-point", "victory-point", "victory-point", "victory-point"],
					true,
					buy ? ["knight", "knight", "knight"] : ["knight", "knight"],
				)

				// An unexpected game phase invalidates the fixture and must fail the test.
				if (base.progress.kind !== "running") throw new Error("Expected running")
				const remaining = [...base.progress.remaining]

				if (buy) {
					const index = remaining.indexOf("victory-point")
					remaining.splice(index, 1)
					remaining.unshift("victory-point")
				}

				const game = Game.make({
					...base,
					buildings: Array.map(base.buildings, building =>
						building.seat === "A" ? { ...building, kind: "city" } : building,
					),
					progress: { ...base.progress, remaining },
				})

				const result = apply(
					game,
					buy
						? { kind: "buy-development", expected: token(game) }
						: { kind: "play-knight", expected: token(game) },
				)

				expect(result.progress.kind).toBe("finished")
				expect(result.progress.turn.timing).toEqual(game.progress.turn.timing)
				// A missing winner must fail this victory assertion.
				expect(Option.getOrThrow(actingView(result).winner).total).toBe(10)
				rejected(result, { kind: "end-turn", expected: token(result) })
			}
		})
		it("checks exact deck completion and retry capacity", () => {
			const source = pendingFixture(count)

			for (const offset of [0, 1]) {
				expect(
					Schema.is(Game)({
						...source,
						revision: GameRevision.make(Number.MAX_SAFE_INTEGER - offset),
						progress:
							source.progress.kind === "deck-pending"
								? {
										...source.progress,
										request: {
											expected: {
												...token(source),
												revision: GameRevision.make(Number.MAX_SAFE_INTEGER - offset),
											},
										},
									}
								: source.progress,
					}),
				).toBe(offset === 1)
			}

			// Abort the test when the fixture does not reach the required state.
			if (source.progress.kind !== "deck-pending") throw new Error("Expected pending")

			const failed = accepted(
				failDevelopmentDeck({ game: source, request: source.progress.request }),
			)

			for (const offset of [1, 2]) {
				const game = Game.make({
					...failed,
					revision: GameRevision.make(Number.MAX_SAFE_INTEGER - offset),
				})

				expect(
					attemptTurn({ game, attempt: { kind: "retry-deck", expected: token(game) } }).kind,
				).toBe(offset === 2 ? "accepted" : "rejected")
			}
		})
	})

it("exhausts the physical deck without per-purchase entropy or partial payments", () => {
	let game = fixture(3, [], true)

	for (let index = 0; index < 25; index++) {
		game = Game.make({
			...game,
			seats: Array.map(game.seats, seat =>
				seat.id === "A" ? { ...seat, hand: { ...seat.hand, ore: 1, wool: 1, grain: 1 } } : seat,
			),
		})
		game = apply(game, { kind: "buy-development", expected: token(game) })
	}

	expect(game.seats[0]?.development.new).toHaveLength(25)
	rejected(game, { kind: "buy-development", expected: token(game) })
	expect(Option.isNone(developmentAttempts(projectFor({ game, viewer: "A" })).buy)).toBe(true)
})

it("keeps old and newly bought same-kind cards separate and carries allowance through a roll", () => {
	let game = fixture(3, ["knight"], true)
	game = apply(game, { kind: "buy-development", expected: token(game) })
	game = finishRobber(apply(game, { kind: "play-knight", expected: token(game) }))
	expect(game.seats[0]?.development.new).toEqual(["knight"])
	rejected(game, { kind: "play-knight", expected: token(game) })
	const source = fixture(3, ["monopoly", "knight"])

	const played = apply(source, {
		kind: "play-monopoly",
		expected: token(source),
		resource: "brick",
	})

	const pending = apply(played, { kind: "roll", expected: token(played) })

	if (pending.progress.kind !== "running" || pending.progress.activity.kind !== "roll-pending")
		// Abort the test when the fixture does not reach the required state.
		throw new Error("Expected roll")

	const rolled = accepted(
		resolveRoll({ game: pending, request: pending.progress.activity.request, dice: [1, 1] }),
	)

	expect(rolled.progress.turn.actionCardUsed).toBe(true)
	rejected(rolled, { kind: "play-knight", expected: token(rolled) })
})

it("takes the last bank card with Plenty and rejects zero bank or oversized aggregate requests", () => {
	const base = fixture(3, ["year-of-plenty"])

	const scarce = Game.make({
		...base,
		seats: Array.map(base.seats, seat => ({
			...seat,
			hand:
				seat.id === "B"
					? { brick: 19, lumber: 19, wool: 19, grain: 19, ore: 18 }
					: { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 },
		})),
	})

	const done = apply(scarce, {
		kind: "play-year-of-plenty",
		expected: token(scarce),
		cards: { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 1 },
	})

	expect(actingView(done).bank).toEqual({
		brick: 0,
		lumber: 0,
		wool: 0,
		grain: 0,
		ore: 0,
	})
	rejected(scarce, {
		kind: "play-year-of-plenty",
		expected: token(scarce),
		cards: { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 2 },
	})

	const empty = Game.make({
		...scarce,
		seats: Array.map(scarce.seats, seat =>
			seat.id === "B" ? { ...seat, hand: { ...seat.hand, ore: 19 } } : seat,
		),
	})

	expect(developmentAttempts(projectFor({ game: empty, viewer: "A" })).plays).toEqual([])
})

for (const after of [false, true])
	it(`locks a failed Knight victim and preserves ${after ? "after" : "before"} timing through retry`, () => {
		const base = fixture(3, ["knight", "monopoly"], after)

		const source = Game.make({
			...base,
			seats: Array.map(base.seats, seat =>
				seat.id === "A" ? seat : { ...seat, hand: { ...seat.hand, brick: 1 } },
			),
		})

		let game = apply(source, { kind: "play-knight", expected: token(source) })
		const victimBuilding = first(Array.filter(game.buildings, building => building.seat === "B"))

		const hex = first(
			Array.filter(
				board.hexes,
				hex => hex.id !== game.robber && hex.vertices.includes(victimBuilding.vertex),
			),
		)

		game = apply(game, {
			kind: "move-robber",
			expected: token(game),
			target: { kind: "hex", hex: hex.id },
		})

		if (actingView(game).turn.kind === "choosing-victim")
			game = apply(game, { kind: "choose-victim", expected: token(game), victim: "B" })

		if (game.progress.kind !== "running" || game.progress.activity.kind !== "theft-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("Expected theft")
		const request = game.progress.activity.request
		const failed = accepted(failTheft({ game, request }))
		rejected(failed, { kind: "play-knight", expected: token(failed) })
		expect(resolveTheft({ game: failed, request, cardIndex: TheftIndex.make(0) }).kind).toBe(
			"rejected",
		)
		const retry = apply(failed, { kind: "retry-theft", expected: token(failed) })

		if (retry.progress.kind !== "running" || retry.progress.activity.kind !== "theft-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("Expected retry")
		expect(retry.progress.activity.request.victim).toBe("B")
		expect(retry.progress.activity.request).not.toEqual(request)

		const done = accepted(
			resolveTheft({
				game: retry,
				request: retry.progress.activity.request,
				cardIndex: TheftIndex.make(0),
			}),
		)

		expect(done.progress.turn).toEqual({ ...source.progress.turn, actionCardUsed: true })
		expect(done.seats[0]?.development.played).toEqual(["knight"])
	})

it("rejects altered inventories, played VP, and inactive newly purchased cards", () => {
	const game = fixture(3, ["knight"])
	expect(
		Schema.is(Game)({
			...game,
			seats: Array.map(game.seats, seat =>
				seat.id === "A" ? { ...seat, development: { ...seat.development, ready: [] } } : seat,
			),
		}),
	).toBe(false)
	expect(
		Schema.is(Game)({
			...game,
			seats: Array.map(game.seats, seat =>
				seat.id === "A"
					? { ...seat, development: { ...seat.development, played: ["victory-point"] } }
					: seat,
			),
		}),
	).toBe(false)
	expect(
		Schema.is(Game)({
			...game,
			seats: Array.map(game.seats, seat =>
				seat.id === "B" ? { ...seat, development: { ...seat.development, new: ["knight"] } } : seat,
			),
		}),
	).toBe(false)
})

it("retains the Largest Army incumbent on a tie and transfers only on a higher army", () => {
	const base = fixture(3, [], true, ["knight", "knight", "knight"])

	// An unexpected game phase invalidates the fixture and must fail the test.
	if (base.progress.kind !== "running") throw new Error("Expected running")
	const remaining = [...base.progress.remaining]

	for (let i = 0; i < 4; i++) remaining.splice(remaining.indexOf("knight"), 1)

	let game = Game.make({
		...base,
		seats: Array.map(base.seats, seat =>
			seat.id === "B"
				? {
						...seat,
						development: { ready: ["knight", "knight"], new: [], played: ["knight", "knight"] },
					}
				: seat,
		),
		progress: { ...base.progress, remaining },
	})

	game = apply(game, { kind: "end-turn", expected: token(game) })
	game = apply(game, { kind: "play-knight", expected: token(game) })
	expect(game.awards.largestArmy).toEqual(Option.some("A"))
	game = finishRobber(game)

	for (let i = 0; i < 3; i++) {
		const pending = apply(game, { kind: "roll", expected: token(game) })

		if (pending.progress.kind !== "running" || pending.progress.activity.kind !== "roll-pending")
			// Abort the test when the fixture does not reach the required state.
			throw new Error("Expected roll")
		game = accepted(
			resolveRoll({ game: pending, request: pending.progress.activity.request, dice: [1, 1] }),
		)
		game = apply(game, { kind: "end-turn", expected: token(game) })
	}

	expect(game.progress.turn.seat).toBe("B")
	game = apply(game, { kind: "play-knight", expected: token(game) })
	expect(game.awards.largestArmy).toEqual(Option.some("B"))
	expect(actingView(game).seats[1]?.playedKnights).toBe(4)
})

it("automatically ends Road Building with one piece left and forbids starting at zero supply", () => {
	const base = fixture(3, ["road-building"])

	const additional = Array.filter(
		board.edges,
		edge => !Array.some(base.roads, road => road.edge === edge.id),
	)

	const roads = [
		...base.roads,
		...Array.map(additional.slice(0, 12), edge => ({ edge: edge.id, seat: "A" as const })),
	]

	const raw = { ...base, roads }
	const candidate = Game.make({ ...raw, awards: { ...raw.awards, longestRoad: Option.some("A") } })
	let game = apply(candidate, { kind: "play-road-building", expected: token(candidate) })
	const turn = actingView(game).turn

	// An unexpected turn phase invalidates the fixture and must fail the test.
	if (turn.kind !== "free-roads") throw new Error("Expected free roads")
	game = apply(game, first(turn.roads))
	expect(Array.filter(game.roads, road => road.seat === "A")).toHaveLength(15)
	expect(actingView(game).turn.kind).toBe("awaiting-roll")

	const exhausted = Game.make({
		...game,
		progress:
			game.progress.kind === "running"
				? { ...game.progress, turn: { ...game.progress.turn, actionCardUsed: false } }
				: game.progress,
	})

	rejected(exhausted, { kind: "play-road-building", expected: token(exhausted) })
})

it("rejects extra resource fields before spending Plenty", () => {
	const game = fixture(3, ["year-of-plenty"])
	const cards = { brick: 2, lumber: 0, wool: 0, ore: 0, grain: 0, extra: 1 }
	rejected(game, { kind: "play-year-of-plenty", expected: token(game), cards })
})

for (const count of [3, 4] as const)
	for (const after of [false, true])
		it(`projects executable choices and exact Knight retry capacity for ${count} seats ${after ? "after" : "before"} roll`, () => {
			const source = fixture(
				count,
				["knight", "monopoly", "year-of-plenty", "road-building"],
				after,
			)

			const local = developmentAttempts(projectFor({ game: source, viewer: "A" }))

			for (const attempt of local.plays) accepted(attemptTurn({ game: source, attempt }))

			if (Option.isSome(local.buy))
				accepted(attemptTurn({ game: source, attempt: local.buy.value }))

			const base = Game.make({
				...source,
				seats: Array.map(source.seats, seat =>
					seat.id === "B" ? { ...seat, hand: { ...seat.hand, brick: 1 } } : seat,
				),
			})

			let game = apply(base, { kind: "play-knight", expected: token(base) })
			const building = first(Array.filter(game.buildings, piece => piece.seat === "B"))

			const hex = first(
				Array.filter(
					board.hexes,
					hex => hex.id !== game.robber && hex.vertices.includes(building.vertex),
				),
			)

			game = apply(game, {
				kind: "move-robber",
				expected: token(game),
				target: { kind: "hex", hex: hex.id },
			})

			if (actingView(game).turn.kind === "choosing-victim")
				if (actingView(game).turn.kind === "choosing-victim")
					game = apply(game, { kind: "choose-victim", expected: token(game), victim: "B" })

			if (game.progress.kind !== "running" || game.progress.activity.kind !== "theft-pending")
				// Abort the test when the fixture does not reach the required state.
				throw new Error("Expected pending theft")
			const failed = accepted(failTheft({ game, request: game.progress.activity.request }))
			const needed = 2 + (after ? 1 : count + 8)

			for (const offset of [needed - 1, needed]) {
				const snapshot = Game.make({
					...failed,
					revision: GameRevision.make(Number.MAX_SAFE_INTEGER - offset),
				})

				const available = projectDraw({ game: snapshot })

				// Abort the test when the fixture does not reach the required state.
				if (Option.isNone(available) || available.value.kind !== "theft-failed")
					throw new Error("Expected failed theft")
				expect(available.value.recovery.kind).toBe(offset === needed ? "retry" : "restart-required")

				const result = attemptTurn({
					game: snapshot,
					attempt: { kind: "retry-theft", expected: token(snapshot) },
				})

				expect(result.kind).toBe(offset === needed ? "accepted" : "rejected")

				if (result.kind === "accepted") {
					const pending = accepted(result)

					if (
						pending.progress.kind !== "running" ||
						pending.progress.activity.kind !== "theft-pending"
					)
						// Abort the test when the fixture does not reach the required state.
						throw new Error("Expected retry")
					accepted(
						resolveTheft({
							game: pending,
							request: pending.progress.activity.request,
							cardIndex: TheftIndex.make(0),
						}),
					)
				}
			}
		})
