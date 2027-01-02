import { Option } from "effect"
import { actingSeat, projectFor, type Game, type PlayerView } from "./game"

export const actingView = (game: Game) => projectFor({ game, viewer: actingSeat({ game }) })

export const developmentAttempts = (view: PlayerView) =>
	view.turn.kind === "actions"
		? { buy: view.turn.buy, plays: view.turn.plays }
		: { buy: Option.none(), plays: view.turn.kind === "awaiting-roll" ? view.turn.plays : [] }

/** The bank as the acting seat sees it. */
export const bankOf = (game: Game) =>
	// These tables play with the bank in sight.
	Option.getOrThrow(actingView(game).bank)
