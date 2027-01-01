import { Array, Config, Effect } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { cardsIn, playTable, trades } from "../../../test/bot-table"

const fullSweep =
	Config.String("SETTLE_TEST_SWEEP").pipe(
		Config.withDefault("pr"),
		Effect.orElseSucceed(() => "pr"),
		Effect.runSync,
	) === "full"

const seeds = fullSweep ? [1, 2, 3] : [1]

/**
 * A few whole games of chosen bots that trade with each other. They check rules
 * every game keeps, never how often something happens: `vpr sweep` measures that.
 */
describe("bot-only games whose seats trade", () => {
	for (const seats of [3, 4])
		for (const seed of seeds)
			it(`reach a winner with no rejected move and at most one offer a turn (${seats} seats, seed ${seed})`, () =>
				Effect.runPromise(
					Effect.gen(function* () {
						// The table itself fails if a card appears or is lost, or if no seat wins.
						const { offers, rejected } = yield* playTable({
							policies: Array.makeBy(seats, () => trades),
							seed,
						})

						expect(rejected).toBe(0)
						expect(Array.filter(offers, ({ accepted }) => accepted).length).toBeGreaterThan(0)

						const asked = Array.map(offers, ({ turn, from }) => `turn ${turn}: ${from}`)
						expect(asked).toEqual(Array.dedupe(asked))

						for (const { terms } of offers) {
							expect(cardsIn(terms.receive)).toBe(1)
							expect(cardsIn(terms.give)).toBeLessThanOrEqual(2)
						}
					}),
				))
})
