import { ServerFrame } from "@settle/protocol"
import { defaultClockRules } from "@settle/server/src/durable-objects/game-room/clock"
import { byId } from "@settle/web/test/play"
import { Array, Effect, Option, Schema } from "effect"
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
	passes,
	places,
	plain,
	play,
	received,
	status,
	type Tab,
	type Table,
} from "./table"

const roll = byId("roll")

const target = byId("placement-target")

const targets = Locator.inside(target, Locator.tag("option"))

const pace = defaultClockRules.pace

/** Lets the bots move, one at a time, until `tab` shows `ready`. */
const untilShown = (table: Table, tab: Tab, ready: Locator.Locator) =>
	Effect.gen(function* () {
		// A bot's whole turn is far shorter than this.
		for (let moves = 0; moves < 200; moves++) {
			if (tab.page.root.all(ready).length > 0) return
			yield* passes(table, pace)
		}

		yield* tab.page.expect(ready).toExist()
	})

/** The player rolls, moves the robber if the roll was a seven, and ends the turn. */
const takesTurn = ({ page }: Tab) =>
	Effect.gen(function* () {
		yield* page.click(roll)

		if (page.root.all(Locator.text("Robber hex target")).length > 0) {
			// The first option asks for a choice.
			const hex = yield* Effect.fromOption(Array.get(page.root.all(targets), 1))
			const id = yield* Effect.fromNullishOr(hex.attrs?.value)

			yield* page.change(target, id)
			yield* page.click("Move robber to hex")

			if (page.root.all(byId("victim-0")).length > 0) yield* page.click(byId("victim-0"))
		}

		yield* page.click("End turn")
	})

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
