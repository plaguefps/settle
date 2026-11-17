import type { BotAttempt, BotView } from "./view"
import { Effect, Option } from "effect"
import { decidePlacement } from "./placement"
import { decideTurn } from "./turn"

/**
 * The bot's whole decision: given one seat's own view, the attempt that seat
 * submits for the decision it owes, or none when it owes nothing. Every
 * attempt is one the engine projected into that view, so a fresh view never
 * yields a rejected attempt. The choice is deterministic for a given view;
 * the bot draws no randomness.
 */
export const decide = (bot: BotView): Effect.Effect<Option.Option<BotAttempt>> =>
	Effect.sync((): Option.Option<BotAttempt> => {
		switch (bot.kind) {
			case "lobby":
				return Option.none()
			case "placing":
				return decidePlacement(bot)
			case "playing":
				return Option.isSome(bot.view.winner) ? Option.none() : decideTurn(bot)
		}
	}).pipe(Effect.withSpan("Bot.decide"))
