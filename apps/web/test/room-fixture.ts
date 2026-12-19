import {
	attemptTurn,
	Game,
	projectFor,
	standardDeck,
	startGame,
	type SeatId,
} from "@settle/game-engine"
import { RoomCode, type View } from "@settle/protocol"
import { Array, Option, Result } from "effect"
import { initializeFixtureDeck } from "../../../packages/game-engine/src/deck-fixture"
import { initApp, type AppModel } from "../src/app/root"
import { completedSetup, purchaseGame } from "./game-fixture"

export const code = RoomCode.make("abcdefghijklmnopqrstuvwxyz")

export const origin = "http://localhost:5199"

/** Seat A to roll, straight after setup. */
// Abort the fixture if completed setup cannot start a game.
export const rollGame = startGame({ setup: completedSetup(3) }).pipe(
	Result.getOrThrow,
	initializeFixtureDeck,
)

export const frameOf = ({
	game,
	viewer,
	version,
}: {
	readonly game: Game
	readonly viewer: SeatId
	readonly version: number
}): View => ({
	kind: "view",
	clocks: [],
	absent: [],
	bots: [],
	overBots: [],
	version,
	view: {
		kind: "playing",
		viewer,
		board: game.board,
		view: projectFor({ game, viewer }),
		action: Option.none(),
	},
})

/** An open connection for `seat` holding `frame`. */
export const seatedWith = (frame: View): AppModel => ({
	...initApp({ origin, code: Option.some(code) }),
	connection: { kind: "open", epoch: 1, attempt: 0 },
	joining: "opened",
	seat: Option.some(frame.view.viewer),
	held: Option.some(frame),
})

const afterSeven = { kind: "after-roll", dice: [3, 4] } as const

const hand = (lumber: number, wool: number, grain: number, brick: number, ore: number) => ({
	lumber,
	wool,
	grain,
	brick,
	ore,
})

/** Seat A rolled seven. B and C both owe a discard, in either order. */
export const discardGame = () => {
	const base = purchaseGame()

	return Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: afterSeven, actionCardUsed: false },
			activity: {
				kind: "discarding",
				window: { opened: base.revision, owing: ["B", "C"] },
			},
		},
		seats: Array.map(base.seats, seat =>
			seat.id === "B"
				? { ...seat, hand: hand(2, 2, 2, 2, 2) }
				: seat.id === "C"
					? { ...seat, hand: hand(2, 2, 2, 2, 1) }
					: { ...seat, hand: hand(1, 1, 1, 1, 1) },
		),
	})
}

/** Seat A rolled seven and must move the robber. */
export const robberGame = () => {
	const base = purchaseGame()

	return Game.make({
		...base,
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: afterSeven, actionCardUsed: false },
			activity: { kind: "moving-robber", cause: "seven" },
		},
	})
}

/** Seat A moved the robber next to seat B and must choose a victim. */
export const victimGame = () => {
	const base = purchaseGame()

	// Missing referenced board geometry must fail the fixture.
	const robber = Option.getOrThrow(
		Array.findFirst(base.board.hexes, hex =>
			Array.some(base.buildings, b => b.seat === "B" && hex.vertices.includes(b.vertex)),
		),
	).id

	return Game.make({
		...base,
		robber,
		seats: Array.map(base.seats, seat =>
			seat.id === "B" ? { ...seat, hand: hand(1, 1, 1, 1, 1) } : seat,
		),
		progress: {
			kind: "running",
			remaining: standardDeck(),
			turn: { seat: "A", timing: afterSeven, actionCardUsed: false },
			activity: { kind: "choosing-victim", cause: "seven" },
		},
	})
}

/** Seat A, rich, offers seat B one brick for one ore. */
export const offerGame = () => {
	const base = purchaseGame()

	const game = Game.make({
		...base,
		seats: Array.map(base.seats, seat =>
			seat.id === "B" ? { ...seat, hand: hand(1, 1, 1, 1, 1) } : seat,
		),
	})

	const turn = projectFor({ game, viewer: "A" }).turn

	// Abort the fixture if seat A cannot propose to seat B.
	if (turn.kind !== "actions") throw new Error("Expected actions")

	const context = Option.getOrThrow(
		Array.findFirst(turn.proposals, proposal => proposal.to === "B"),
	)

	const offered = attemptTurn({
		game,
		attempt: {
			kind: "propose-trade",
			expected: context.expected,
			to: "B",
			terms: { give: hand(0, 0, 0, 1, 0), receive: hand(0, 0, 0, 0, 1) },
		},
	})

	// Abort the fixture if the engine refuses the offer.
	if (offered.kind !== "accepted") throw new Error("Expected the offer to stand")

	return offered.game
}
