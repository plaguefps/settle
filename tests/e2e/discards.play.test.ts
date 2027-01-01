import {
	attemptTurn,
	Game,
	projectDraw,
	projectFor,
	resolveRoll,
	type SeatId,
} from "@settle/game-engine"
import { ServerFrame } from "@settle/protocol"
import {
	defaultClockRules,
	RoomClocks,
	withAbsent,
} from "@settle/server/src/durable-objects/game-room/clock"
import { arm } from "@settle/server/src/durable-objects/game-room/timeouts"
import { Array, Effect, Number as Num, Option, Record, Schema } from "effect"
import { TestClock } from "effect/testing"
import { describe, expect } from "vite-plus/test"
import {
	away,
	closed,
	expectConverged,
	passes,
	places,
	play,
	received,
	reopens,
	startGame,
	status,
	storedRoom,
	type Tab,
	type Table,
} from "./table"

const none = { brick: 0, lumber: 0, wool: 0, grain: 0, ore: 0 }

/** A started room of three, placed, with seat A to roll. */
const startsPlay = (table: Table) =>
	Effect.gen(function* () {
		const tabs = yield* startGame(table)
		const { A, B, C } = tabs

		for (const tab of [A, B, C, C, B, A]) {
			yield* places(tab, "settlement")
			yield* places(tab, "road")
		}

		return tabs
	})

/** The room rolls a seven while seats A and B hold more cards than the limit. */
const rollsSeven = (table: Table, absent: ReadonlyArray<SeatId> = []) =>
	Effect.gen(function* () {
		const room = yield* storedRoom(table)

		if (room.kind !== "playing") return expect.unreachable("The game runs")

		const hands = { A: { ...none, wool: 9 }, B: { ...none, ore: 9 }, C: none, D: none }

		const rich = Game.make({
			...room.game,
			seats: Array.map(room.game.seats, seat => ({ ...seat, hand: hands[seat.id] })),
		})

		const { turn } = projectFor({ game: rich, viewer: "A" })

		if (turn.kind !== "awaiting-roll") return expect.unreachable("Seat A is to roll")
		const asked = attemptTurn({ game: rich, attempt: turn.roll })

		if (asked.kind !== "accepted") return expect.unreachable("The roll is legal")
		const draw = Option.getOrThrow(projectDraw({ game: asked.game }))

		if (draw.kind !== "roll-pending") return expect.unreachable("The roll draws dice")
		const result = resolveRoll({ game: asked.game, request: draw.request, dice: [3, 4] })

		if (result.kind !== "accepted") return expect.unreachable("The dice are legal")

		// The room stores nothing without the clocks that belong to it.
		const seven = yield* Effect.provideService(
			arm(
				withAbsent({
					room: { ...room, version: room.version + 1, game: result.game },
					absent,
				}),
			),
			RoomClocks,
			defaultClockRules,
		)

		yield* table.room.wakeWith(seven)

		return seven
	})

/** The version and the move of each view the room sent `tab` after `version`. */
const shownAfter = (tab: Tab, version: number) =>
	Effect.map(
		Effect.forEach(received(tab), frame => Schema.decodeEffect(ServerFrame)(frame), {
			concurrency: 1,
		}),
		Array.flatMap(frame =>
			frame.kind === "snapshot" && frame.version > version && frame.stage.kind === "playing"
				? [
						Option.map(frame.stage.action, ({ seat, kind, exchange }) => ({
							version: frame.version,
							seat,
							kind,
							given: Option.map(exchange, ({ give }) => Num.sumAll(Record.values(give))),
						})),
					]
				: [],
		),
	)

describe("a seven", () => {
	play("shows every seat each discard that the room makes at the same time", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startsPlay(table)
			const { version } = yield* rollsSeven(table)

			// Neither player chose in time, so one alarm finds both discards due.
			yield* passes(table, defaultClockRules.discard)

			for (const tab of [A, B, C]) {
				const shown = yield* shownAfter(tab, version)

				expect(shown).toEqual([
					Option.some({ version: version + 1, seat: "A", kind: "discard", given: Option.some(4) }),
					Option.some({ version: version + 2, seat: "B", kind: "discard", given: Option.some(4) }),
				])
			}

			yield* expectConverged(table, [A, B, C])
		}),
	)

	play("lets an absent player back in while the discards of others are overdue", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startsPlay(table)

			yield* rollsSeven(table, ["C"])

			// The discards are due, but the player is back before the alarm runs.
			yield* TestClock.adjust(defaultClockRules.discard)
			const back = yield* reopens(table, C)

			expect(closed(back)).toEqual([Option.none()])
			yield* back.page.expect(status).toHaveText(/Connected\./)
			yield* A.page.expect(away("C")).toBeAbsent()
			yield* expectConverged(table, [A, B, back])
		}),
	)
})
