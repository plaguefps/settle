import { ServerFrame } from "@settle/protocol"
import { Effect, Option, Schema } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import {
	addBot,
	clock,
	closed,
	createRoom,
	dialed,
	expectConverged,
	logged,
	pace,
	passes,
	places,
	plain,
	play,
	received,
	roll,
	status,
	takesTurn,
	turn,
	untilShown,
} from "./table"

describe("a player alone with two bots", () => {
	play("creates the room, places, and plays a round against them", table =>
		Effect.gen(function* () {
			const A = yield* createRoom(table)
			const { page } = A

			yield* addBot(A)
			yield* addBot(A)
			yield* page.expect(Locator.attr("aria-label", "Seats")).toHaveText(/Seat C: bot/)
			yield* page.click("Start game with 3 seats")

			yield* places(A, "settlement")
			yield* places(A, "road")
			yield* page.expect(turn).toHaveText("Seat B is placing a settlement")
			yield* page.expect(clock).toHaveText("")

			// The bots place four settlements and roads between them, one pace apart.
			yield* passes(table, 8 * pace - 1)
			yield* page.expect(turn).toHaveText("Seat B is placing a road")
			yield* passes(table, 1)
			yield* page.expect(clock).toHaveText("180s")
			yield* expectConverged(table, [A])

			yield* places(A, "settlement")
			yield* places(A, "road")
			yield* takesTurn(A)
			yield* page.expect(turn).toHaveText("Seat B is about to roll")
			yield* untilShown(table, A, roll)

			yield* page.expect(logged("Seat C rolled")).toExist()
			yield* page.expect(turn).toHaveText("Your turn: roll the dice")
			yield* page.expect(clock).toHaveText("10s")
			yield* takesTurn(A)
			yield* expectConverged(table, [A])

			// One connection throughout, and nobody was ever away.
			expect(dialed(A)).toEqual([plain(table)])
			expect(closed(A)).toEqual([Option.none()])
			yield* page.expect(status).toHaveText(/Connected\./)

			const rolled = new Set<string>()

			for (const text of received(A)) {
				const message = yield* Schema.decodeEffect(ServerFrame)(text)

				if (message.kind !== "snapshot") continue
				expect(message.absent).toEqual([])

				if (message.stage.kind === "lobby") continue
				expect(message.bots).toEqual(["B", "C"])
				expect(message.stage.view.own.id).toBe("A")

				// What a bot does is its own move, never the room's for a player.
				if (message.stage.kind !== "playing") continue
				expect(Option.exists(message.stage.action, ({ auto }) => auto)).toBe(false)
				Option.map(message.stage.action, ({ seat, kind }) => kind === "roll" && rolled.add(seat))
			}

			expect([...rolled]).toEqual(["A", "B", "C"])
		}),
	)
})
