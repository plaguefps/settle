import type {
	PlacementView,
	PlayerView,
	SeatId,
	SetupAttempt,
	TurnAttempt,
} from "@settle/game-engine"
import type { Board } from "@settle/game-model"

/**
 * Everything a bot may read: one seat's own projected view, exactly what the
 * room sends that seat's browser. It is structurally the `placing` and
 * `playing` members of the protocol `RoomView` (plus an empty lobby), so the
 * room can hand a bot the value `viewFor` produced for the bot's seat.
 *
 * `PlacementView` and `PlayerView` are the engine's per-viewer projections:
 * only `own` holds a hand or development cards, other seats appear as public
 * counts, and the deck appears as a count. The board is public. Nothing here
 * can carry a `Game`, a `Setup`, another seat's hand, or the deck order.
 */
export type BotView =
	| { readonly kind: "lobby" }
	| {
			readonly kind: "placing"
			readonly viewer: SeatId
			readonly board: Board
			readonly view: PlacementView
	  }
	| {
			readonly kind: "playing"
			readonly viewer: SeatId
			readonly board: Board
			readonly view: PlayerView
	  }

/** What a bot submits: an attempt the engine projected for its own seat. */
export type BotAttempt = SetupAttempt | TurnAttempt

/** The view during normal play, as the turn heuristics read it. */
export type PlayingBotView = Extract<BotView, { readonly kind: "playing" }>

/** The view during initial placement, as the placement heuristics read it. */
export type PlacingBotView = Extract<BotView, { readonly kind: "placing" }>
