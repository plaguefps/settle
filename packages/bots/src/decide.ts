import type { BotAttempt, BotView } from "./view"
import { Array, Effect, Option, Random } from "effect"
import { decidePlacement } from "./placement"
import { decideTurn } from "./turn"

/** The attempts about equally good for the decision the seat owes; none when it owes nothing. */
const choicesFor = (bot: BotView): ReadonlyArray<BotAttempt> => {
	switch (bot.kind) {
		case "lobby":
			return []
		case "placing":
			return decidePlacement(bot)
		case "playing":
			return Option.isSome(bot.view.winner) ? [] : decideTurn(bot)
	}
}

/**
 * The bot's whole decision: given one seat's own view, the attempt that seat
 * submits for the decision it owes, or none when it owes nothing. Every
 * attempt is one the engine projected into that view, or is composed from the
 * seat's own hand, so a fresh view never yields a rejected attempt. Among
 * attempts about equally good it picks one with Effect's `Random`.
 */
export const decide = (bot: BotView): Effect.Effect<Option.Option<BotAttempt>> =>
	Effect.suspend(() => {
		const choices = choicesFor(bot)

		return choices.length > 1 && Array.isReadonlyArrayNonEmpty(choices)
			? Effect.asSome(Random.choice(choices))
			: Effect.succeed(Array.head(choices))
	}).pipe(Effect.withSpan("Bot.decide"))
