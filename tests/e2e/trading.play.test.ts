import type { TradeTerms } from "@settle/game-engine"
import { byId } from "@settle/web/test/play"
import { Array, Effect, Option, Record } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import {
	clock,
	expectConverged,
	logged,
	pace,
	passes,
	play,
	roll,
	startPlaying,
	storedRoom,
	type Tab,
	type Table,
	untilShown,
} from "./table"

const accept = byId("trade-accept")

const decline = byId("trade-close-recipient")

const endTurn = Locator.text("End turn")

/** Every resource, in the order the page lists them. */
const resources = ["lumber", "wool", "grain", "brick", "ore"] as const

type Resource = (typeof resources)[number]

type Hand = Readonly<Record<Resource, number>>

const playing = (table: Table) =>
	Effect.map(storedRoom(table), room =>
		room.kind === "playing" ? room.game : expect.unreachable("The game runs"),
	)

/** The hand the room holds for `seat`. */
const handOf = (table: Table, seat: "A" | "B" | "C") =>
	Effect.map(playing(table), ({ seats }) =>
		Array.findFirst(seats, ({ id }) => id === seat).pipe(
			Option.map(({ hand }): Hand => hand),
			Option.getOrThrow,
		),
	)

/** The room holds `hand` for `seat`. */
const holds = (table: Table, seat: "A" | "B" | "C", hand: Hand) =>
	Effect.map(handOf(table, seat), held => {
		expect(held).toEqual(hand)
	})

/** The offer the room holds open. */
const openOffer = (table: Table) =>
	Effect.map(playing(table), ({ progress }) =>
		progress.kind === "running" && progress.activity.kind === "ready"
			? Option.getOrThrow(progress.activity.offer)
			: expect.unreachable("An offer is open"),
	)

const listed = (cards: Hand) =>
	Array.join(
		Array.map(
			Array.filter(resources, resource => cards[resource] > 0),
			resource => `${cards[resource]} ${resource}`,
		),
		", ",
	)

const written = (terms: TradeTerms) =>
	`give ${listed(terms.give)}; request ${listed(terms.receive)}`

/** A hand after giving `out` and taking `back`. */
const swapped = (hand: Hand, out: Hand, back: Hand): Hand =>
	Record.map(hand, (count, resource) => count - out[resource] + back[resource])

/** The own-hand ledger, which only the seat's own panel shows. */
const ownHand = Locator.inside(Locator.attr("data-slot", "seat-summaries"), Locator.tag("dl"))

/** The player's own panel lists `hand`. */
const showsHand = ({ page }: Tab, hand: Hand) =>
	page.expect(ownHand).toHaveText(
		Array.join(
			Array.map(resources, each => `${each}${hand[each]}`),
			"",
		),
	)

/** Lets the bots move until a bot asks seat A for cards it holds. Seat A turns down any other offer and idles through its own turns. */
const untilAsked = (table: Table, A: Tab) =>
	Effect.gen(function* () {
		const { page } = A

		for (let moves = 0; moves < 2000; moves++) {
			if (page.root.all(accept).length > 0) return

			if (page.root.all(decline).length > 0) yield* page.click(decline)
			else if (page.root.all(roll).length > 0) yield* page.click(roll)
			else if (page.root.all(endTurn).length > 0) yield* page.click(endTurn)
			else yield* passes(table, pace)
		}

		yield* page.expect(accept).toExist()
	})

describe("a player trading with two bots", () => {
	play("accepts one bot's offer and declines another", table =>
		Effect.gen(function* () {
			const A = yield* startPlaying(table)
			const { page } = A

			for (const answer of ["accepted", "declined"] as const) {
				yield* untilAsked(table, A)
				const { from, terms } = yield* openOffer(table)

				// A bot may make the offer; the fixture seats only B and C beside the player.
				if (from !== "B" && from !== "C") return expect.unreachable("A bot offers")
				const mine = yield* handOf(table, "A")
				const theirs = yield* handOf(table, from)

				yield* page
					.expect(
						Locator.text(
							`Seat ${from} offers you ${listed(terms.give)} for your ${listed(terms.receive)}.`,
						),
					)
					.toExist()
				yield* page.expect(logged(`Seat ${from} offered seat A ${written(terms)}.`)).toExist()
				yield* page.expect(clock).toHaveText(/^Seat A to answer the trade offer: 10 s left\./)
				expect(Array.last(A.focused)).toEqual(Option.some("trade-close-recipient"))

				yield* page.click(answer === "accepted" ? accept : decline)
				yield* page
					.expect(
						logged(
							answer === "accepted"
								? `Seat A accepted seat ${from} to seat A: ${written(terms)}. Both payments transferred. Bank unchanged.`
								: `Seat A closed seat ${from} to seat A: ${written(terms)}. No cards moved.`,
						),
					)
					.toExist()

				const paid = answer === "accepted"
				const hand = paid ? swapped(mine, terms.receive, terms.give) : mine

				yield* holds(table, "A", hand)
				yield* holds(table, from, paid ? swapped(theirs, terms.give, terms.receive) : theirs)
				yield* showsHand(A, hand)
				yield* page.expect(decline).toBeAbsent()
				expect(Array.last(A.focused)).toEqual(Option.some("turn-status"))
				yield* page.expect(clock).toHaveText(`Seat ${from} to finish the turn: the bot is playing.`)
				yield* expectConverged(table, [A])
			}

			// The bot plays on, and the player's turn comes round.
			yield* page.expect(roll).toBeAbsent()
			yield* passes(table, pace)
			yield* expectConverged(table, [A])
		}),
	)

	play("has its own offer taken by a bot a pace later", table =>
		Effect.gen(function* () {
			const A = yield* startPlaying(table)
			const { page } = A
			const none = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

			/** Offers seat B one `give` for one `receive`; true once the bot took it. */
			const offers = (give: Resource, receive: Resource) =>
				Effect.gen(function* () {
					const terms = { give: { ...none, [give]: 1 }, receive: { ...none, [receive]: 1 } }
					const mine = yield* handOf(table, "A")

					yield* page.click("Propose as seat A to seat B")
					yield* page.type(byId(`trade-give-${give}`), "1")
					yield* page.type(byId(`trade-receive-${receive}`), "1")
					yield* page.click("Send offer")
					yield* page.expect(logged(`Seat A offered seat B ${written(terms)}.`)).toExist()
					yield* page
						.expect(clock)
						.toHaveText(/^Seat B to answer the trade offer: the bot is playing\./)
					yield* passes(table, pace - 1)
					yield* page.expect(byId("trade-close-proposer")).toExist()
					yield* passes(table, 1)
					yield* page.expect(byId("trade-close-proposer")).toBeAbsent()

					const took = `Seat B accepted seat A to seat B: ${written(terms)}. Both payments transferred. Bank unchanged.`

					const taken = page.root.all(logged(took)).length > 0
					const hand = taken ? swapped(mine, terms.give, terms.receive) : mine

					yield* holds(table, "A", hand)
					yield* showsHand(A, hand)

					return taken
				})

			for (let turn = 0; turn < 12; turn++) {
				yield* page.click(roll)
				yield* untilShown(table, A, endTurn)
				const mine = yield* handOf(table, "A")
				const theirs = yield* handOf(table, "B")

				// The player asks only for cards the bot holds, a few times before the turn clock runs out.
				const swaps = Array.flatMap(resources, give =>
					Array.map(
						Array.filter(
							resources,
							receive => receive !== give && mine[give] > 0 && theirs[receive] > 0,
						),
						receive => ({ give, receive }),
					),
				)

				for (const { give, receive } of swaps.slice(0, 20)) {
					if (yield* offers(give, receive)) {
						yield* expectConverged(table, [A])

						return
					}
				}

				yield* page.click(endTurn)
				yield* untilShown(table, A, roll)
			}

			expect.unreachable("No bot took an offer")
		}),
	)
})
