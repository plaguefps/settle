import { Option } from "effect"
import { actingSeat, projectFor, type Game, type PlayerView } from "./game"

export const actingView = (game: Game) => projectFor({ game, viewer: actingSeat({ game }) })

export const developmentAttempts = (view: PlayerView) =>
	view.turn.kind === "actions"
		? { buy: view.turn.buy, plays: view.turn.plays }
		: { buy: Option.none(), plays: view.turn.kind === "awaiting-roll" ? view.turn.plays : [] }
