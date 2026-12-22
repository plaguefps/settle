import { Game, attemptTurn, standardDeck, type DevelopmentCard } from "@settle/game-engine"
import { Array, Schema, Option } from "effect"
import { actingView } from "../../../../packages/game-engine/src/view-fixture"
import { purchaseGame } from "./game-fixture"
import { winningRoadPurchase } from "./victory-fixture"

type DevelopmentGameInput = {
	readonly card: DevelopmentCard
	readonly beforeRoll: boolean
}

export const developmentGame = ({ card, beforeRoll }: DevelopmentGameInput) => {
	const base = purchaseGame()

	// An unexpected game phase invalidates the fixture and must fail the test.
	if (base.progress.kind !== "running") throw new Error("Expected running fixture")

	return Schema.decodeSync(Game)({
		...base,
		progress: {
			...base.progress,
			remaining: Array.remove(
				standardDeck(),
				// Abort the fixture if its required card is missing from the deck.
				Option.getOrThrow(Array.findFirstIndex(standardDeck(), kind => kind === card)),
			),
			turn: {
				...base.progress.turn,
				timing: beforeRoll ? { kind: "before-roll" } : base.progress.turn.timing,
			},
		},
		seats: Array.map(base.seats, seat =>
			seat.id === "A" ? { ...seat, development: { ready: [card], new: [], played: [] } } : seat,
		),
	})
}

export const winningDevelopmentPurchase = () => {
	const base = winningRoadPurchase().game

	// An unexpected game phase invalidates the fixture and must fail the test.
	if (base.progress.kind !== "running") throw new Error("Expected running fixture")
	const remaining = Array.filter(standardDeck(), card => card !== "victory-point")

	return Schema.decodeSync(Game)({
		...base,
		progress: {
			...base.progress,
			remaining: ["victory-point", "victory-point", "victory-point", "victory-point", ...remaining],
		},
		seats: Array.map(base.seats, seat =>
			seat.id === "A"
				? {
						...seat,
						hand: { brick: 0, lumber: 0, grain: 1, wool: 1, ore: 1 },
						development: { ready: ["victory-point"], new: [], played: [] },
					}
				: seat,
		),
	})
}

export const winningDevelopmentAction = (card: "knight" | "road-building") => {
	const base = winningRoadPurchase().game

	// An unexpected game phase invalidates the fixture and must fail the test.
	if (base.progress.kind !== "running") throw new Error("Expected running fixture")
	const played = card === "knight" ? (["knight", "knight"] as const) : []
	let remaining = standardDeck()

	for (const held of [card, ...played])
		remaining = Array.remove(
			remaining,
			// Abort the fixture if its required card is missing from the deck.
			Option.getOrThrow(Array.findFirstIndex(remaining, candidate => candidate === held)),
		)

	return Schema.decodeSync(Game)({
		...base,
		progress: {
			...base.progress,
			remaining,
			turn: { ...base.progress.turn, timing: { kind: "before-roll" } },
		},
		seats: Array.map(base.seats, seat =>
			seat.id === "A" ? { ...seat, development: { ready: [card], new: [], played } } : seat,
		),
	})
}

export const scarcePlentyGame = (oreInBank: 0 | 1) => {
	const base = developmentGame({ card: "year-of-plenty", beforeRoll: false })

	return Schema.decodeSync(Game)({
		...base,
		seats: Array.map(base.seats, seat => ({
			...seat,
			hand:
				seat.id === "B"
					? { lumber: 19, brick: 19, wool: 19, grain: 19, ore: 19 - oreInBank }
					: { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 },
		})),
	})
}

export const limitedRoadGame = (roads: 14 | 15) => {
	let game = developmentGame({ card: "road-building", beforeRoll: false })

	while (Array.filter(game.roads, road => road.seat === "A").length < roads) {
		game = Schema.decodeSync(Game)({
			...game,
			seats: Array.map(game.seats, seat => ({
				...seat,
				hand:
					seat.id === "A"
						? { lumber: 19, brick: 19, wool: 0, grain: 0, ore: 0 }
						: { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 },
			})),
		})
		const turn = actingView(game).turn

		// An unexpected turn phase invalidates the fixture and must fail the test.
		if (turn.kind !== "actions") throw new Error("Expected actions")

		// Abort the fixture if its required build is unavailable.
		const attempt = Option.getOrThrow(
			Array.findFirst(turn.builds, attempt => attempt.target.kind === "road"),
		)

		const result = attemptTurn({ game, attempt })

		// A rejected fixture action must abort the test.
		if (result.kind !== "accepted") throw new Error("Expected road purchase")
		game = result.game
	}

	return game
}
