import type { TradeTerms } from "@settle/game-engine"
import { colorName } from "@settle/web/test/fixtures/room-fixture"
import { byId } from "@settle/web/test/harness/play"
import { flyingCards, landingOf } from "@settle/web/test/harness/scene"
import { Array, Effect, Option, Record, String as Str } from "effect"
import { Locator } from "effect/ui/testing"
import { describe, expect } from "vite-plus/test"
import {
	clock,
	endTurn,
	expectConverged,
	logged,
	namesAt,
	pace,
	passes,
	places,
	play,
	received,
	roll,
	startGame,
	startPlaying,
	storedRoom,
	type Tab,
	type Table,
	turn,
	untilShown,
} from "./table"

const accept = byId("trade-accept")

const decline = byId("trade-close-recipient")

/** What the player answered, which the page shows for as long as the offer is open. */
const answered = Locator.attr("data-slot", "trade-status")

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

const written = (terms: TradeTerms) => `${listed(terms.give)} for ${listed(terms.receive)}`

/** The log's newest line, which is its first. */
const newest = ({ page }: Tab) =>
	Option.map(
		Array.head(page.root.all(Locator.inside(byId("game-log"), Locator.tag("p")))),
		Locator.textOf,
	)

/** A hand after giving `out` and taking `back`. */
const swapped = (hand: Hand, out: Hand, back: Hand): Hand =>
	Record.map(hand, (count, resource) => count - out[resource] + back[resource])

/** The player's own hand, below the board. */
const ownHand = Locator.attr("data-slot", "resources")

/** The page lists `hand` as the player's own. */
const showsHand = ({ page }: Tab, hand: Hand) =>
	Effect.gen(function* () {
		// The test host runs no animation, so the cards of earlier rolls land here.
		yield* Effect.forEach(page.root.all(flyingCards), card => page.mounted(...landingOf(card)), {
			concurrency: 1,
			discard: true,
		})
		yield* page.expect(ownHand).toHaveText(
			Array.join(
				Array.map(
					Array.filter(resources, each => hand[each] > 0),
					each => `${hand[each]} ${each}`,
				),
				"",
			),
		)
	})

/** Lets the bots move until a bot opens an offer asking for cards seat A holds. Seat A declines any other offer and idles through its own turns. */
const untilAsked = (table: Table, A: Tab) =>
	Effect.gen(function* () {
		const { page } = A

		for (let moves = 0; moves < 2000; moves++) {
			if (page.root.all(accept).length > 0 && page.root.all(turn).length > 0) {
				const text = Locator.textOf(page.root.all(turn)[0]!)

				if (Str.endsWith("offers a trade")(text)) return
			}

			if (page.root.all(decline).length > 0 && page.root.all(turn).length > 0) {
				const text = Locator.textOf(page.root.all(turn)[0]!)

				if (Str.endsWith("offers a trade")(text)) {
					yield* page.click(decline)
					continue
				}
			}

			if (page.root.all(roll).length > 0) yield* page.click(roll)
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

				yield* page.expect(turn).toHaveText(`${colorName(from)} offers a trade`)
				yield* page.expect(logged(`${colorName(from)} offered ${written(terms)}`)).toExist()
				yield* page.expect(clock).toHaveText("15s")
				expect(Array.last(A.focused)).toEqual(Option.some("trade-close-recipient"))

				yield* page.click(answer === "accepted" ? accept : decline)

				// Let the other bot respond and the offering bot confirm (or close) the open offer.
				for (let step = 0; step < 8 && page.root.all(answered).length > 0; step++)
					yield* passes(table, pace)

				const paid = answer === "accepted"
				const hand = paid ? swapped(mine, terms.receive, terms.give) : mine

				yield* holds(table, "A", hand)
				yield* holds(table, from, paid ? swapped(theirs, terms.give, terms.receive) : theirs)
				yield* showsHand(A, hand)
				yield* page.expect(answered).toBeAbsent()
				yield* page.expect(decline).toBeAbsent()
				yield* page.expect(turn).toHaveText(`${colorName(from)} is playing`)
				yield* page.expect(clock).toHaveText("")
				yield* expectConverged(table, [A])
			}

			// The bot plays on, and the player's turn comes round.
			yield* page.expect(roll).toBeAbsent()
			yield* passes(table, pace)
			yield* expectConverged(table, [A])
		}),
	)

	play("has its own open offer accepted by a bot and confirms the trade", table =>
		Effect.gen(function* () {
			const A = yield* startPlaying(table)
			const { page } = A
			const none = { lumber: 0, wool: 0, grain: 0, brick: 0, ore: 0 }

			/** Offers the table one `give` for one `receive`, then confirms if a bot accepts. */
			const offers = (give: Resource, receive: Resource) =>
				Effect.gen(function* () {
					const terms = { give: { ...none, [give]: 1 }, receive: { ...none, [receive]: 1 } }
					const mine = yield* handOf(table, "A")

					yield* page.click(byId("trade-open"))
					// The steppers' buttons need a real pointer, so their arrow keys stand in.
					yield* page.keydown(byId(`trade-give-${give}-count`), "ArrowUp")
					yield* page.keydown(byId(`trade-get-${receive}-count`), "ArrowUp")
					yield* page.click(byId("trade-offer"))
					expect(newest(A)).toEqual(Option.some(`You offered ${written(terms)}`))
					yield* page.expect(turn).toHaveText("Waiting for trade responses")
					yield* passes(table, pace - 1)
					yield* page.expect(byId("trade-close-proposer")).toExist()
					// Let both bots respond (one after the other).
					yield* passes(table, 1)
					yield* passes(table, pace)

					const partner = Array.findFirst(
						["B", "C"] as const,
						seat => page.root.all(byId(`trade-confirm-${seat}`)).length > 0,
					)

					if (Option.isNone(partner)) {
						// Both bots declined, so the open offer auto-closed.
						yield* page.expect(byId("trade-close-proposer")).toBeAbsent()
						yield* holds(table, "A", mine)

						return false
					}

					yield* page.expect(turn).toHaveText("Review trade responses")
					yield* page.click(byId(`trade-confirm-${partner.value}`))
					yield* page.expect(byId("trade-close-proposer")).toBeAbsent()

					const hand = swapped(mine, terms.give, terms.receive)

					yield* holds(table, "A", hand)
					yield* showsHand(A, hand)

					return true
				})

			for (let turns = 0; turns < 12; turns++) {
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

describe("a player who blocks another's trades", () => {
	play("sees none of their offers until they let them through again", table =>
		Effect.gen(function* () {
			const { A, B, C } = yield* startGame(table)
			const names = yield* namesAt(table)

			for (const tab of [A, B, C, C, B, A]) {
				yield* places(tab, "settlement")
				yield* places(tab, "road")
			}

			const counter = byId("trade-counter")
			const block = byId("block-A")
			const answer = Locator.attr("aria-label", `${names("B")}'s answer`)
			const heard = [received(A).length, received(C).length]

			yield* B.page.click(block)
			yield* B.page.expect(block).toHaveAttribute("aria-label", `Unblock ${names("A")}'s trades`)

			// Nobody else is told, or sent anything that would let them guess.
			expect([received(A).length, received(C).length]).toEqual(heard)
			yield* A.page.click(roll)
			yield* untilShown(table, A, endTurn)

			/** Seat A offers the table a card it holds. */
			const offers = Effect.gen(function* () {
				const hand = yield* handOf(table, "A")

				const give = Option.getOrThrow(Array.findFirst(resources, each => hand[each] > 0))
				const receive = give === "ore" ? "wool" : "ore"

				yield* A.page.click(byId("trade-open"))
				yield* A.page.keydown(byId(`trade-give-${give}-count`), "ArrowUp")
				yield* A.page.keydown(byId(`trade-get-${receive}-count`), "ArrowUp")
				yield* A.page.click(byId("trade-offer"))
			})

			yield* offers
			yield* C.page.expect(counter).toExist()
			yield* B.page.expect(counter).toBeAbsent()
			yield* A.page.expect(answer).toHaveAttribute("data-answer", "pending")
			yield* passes(table, pace)
			yield* A.page.expect(answer).toHaveAttribute("data-answer", "declined")
			yield* A.page.expect(logged(`${names("B")} declined`)).toExist()
			yield* B.page.expect(counter).toBeAbsent()
			yield* C.page.click(decline)
			yield* A.page.expect(byId("trade-close-proposer")).toBeAbsent()

			yield* B.page.click(block)
			yield* B.page.expect(block).toHaveAttribute("aria-label", `Block ${names("A")}'s trades`)
			yield* offers
			yield* B.page.expect(counter).toExist()

			// One press on the offer itself turns it down, and blocks what comes after it.
			yield* B.page.click(byId("offer-block"))
			yield* B.page.expect(counter).toBeAbsent()
			yield* B.page.expect(block).toHaveAttribute("aria-label", `Unblock ${names("A")}'s trades`)
			yield* A.page.expect(answer).toHaveAttribute("data-answer", "declined")

			// Let through again, it can still be countered. A block puts that counter away with it.
			yield* B.page.click(block)
			yield* B.page.click(counter)
			yield* B.page.expect(byId("trade-send-counter")).toExist()
			yield* B.page.click(block)
			yield* B.page.expect(byId("trade-send-counter")).toBeAbsent()

			const tells = (tab: Tab) => Array.some(received(tab), Str.includes('"blocked":["'))

			expect([tells(A), tells(B), tells(C)]).toEqual([false, true, false])
			yield* expectConverged(table, [A, B, C])
		}),
	)
})
