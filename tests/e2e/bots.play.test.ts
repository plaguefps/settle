import { ServerFrame } from "@settle/protocol"
import { byId } from "@settle/web/test/play"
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
			yield* page
				.expect(clock)
				.toHaveText("Seat B to place a settlement and road: the bot is playing.")

			// The bots place four settlements and roads between them, one pace apart.
			yield* passes(table, 8 * pace - 1)
			yield* page.expect(byId("setup-status")).toHaveText(/Seat B .* is placing a road/)
			yield* passes(table, 1)
			yield* page.expect(clock).toHaveText("Seat A to place a settlement and road: 180 s left.")
			yield* expectConverged(table, [A])

			yield* places(A, "settlement")
			yield* places(A, "road")
			yield* takesTurn(A)
			yield* page.expect(clock).toHaveText("Seat B to roll: the bot is playing.")
			yield* untilShown(table, A, roll)

			yield* page.expect(logged("Seat C ended turn. Seat A to roll.")).toExist()
			yield* page.expect(clock).toHaveText("Seat A to roll: 10 s left.")
			yield* takesTurn(A)
			yield* expectConverged(table, [A])

			// One connection throughout, and nobody was ever away.
			expect(dialed(A)).toEqual([plain(table)])
			expect(closed(A)).toEqual([Option.none()])
			yield* page.expect(status).toHaveText(/Connected\./)

			const rolled = new Set<string>()

			for (const text of received(A)) {
				const message = yield* Schema.decodeEffect(ServerFrame)(text)

				if (message.kind !== "view") continue
				expect(message.absent).toEqual([])

				if (message.view.kind === "lobby") continue
				expect(message.bots).toEqual(["B", "C"])
				expect(message.view.view.own.id).toBe("A")

				// What a bot does is its own move, never the room's for a player.
				if (message.view.kind !== "playing") continue
				expect(Option.exists(message.view.action, ({ auto }) => auto)).toBe(false)
				Option.map(message.view.action, ({ seat, kind }) => kind === "roll" && rolled.add(seat))
			}

			expect([...rolled]).toEqual(["A", "B", "C"])
		}),
	)
})
