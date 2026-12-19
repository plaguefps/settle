import type { Html } from "effect/ui/html"
import { type SeatId, type PlayerView } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { cn } from "cn"
import { Array, Option } from "effect"
import { Message } from "../app/message"
import { type Placement } from "../app/screen"
import { button } from "./styles"

const holdings = (setup: Placement | PlayerView, id: SeatId) =>
	"own" in setup
		? setup.own.id === id
			? Option.some(setup.own.hand)
			: Option.none()
		: Option.map(
				Array.findFirst(setup.seats, seat => seat.id === id),
				seat => seat.hand,
			)

export const seatSummaries = ({
	setup,
	bots,
	removable,
	busy,
	h,
}: {
	readonly setup: Placement | PlayerView
	/** The seats bots hold. */
	readonly bots: ReadonlyArray<SeatId>
	/** The seats this browser's player may remove, so a bot takes them back. */
	readonly removable: ReadonlyArray<SeatId>
	readonly busy: boolean
	readonly h: Html.H<Message>
}) =>
	h.section
		.attr("data-slot", "seat-summaries")
		.class(cn("my-6 grid grid-cols-seats gap-6"))
		.attr("aria-label", "Seats and initial resources")
		.children(
			Array.map(setup.seats, seat => {
				const name = `Seat ${seat.id} (${seat.color})${bots.includes(seat.id) ? " (bot)" : ""}`

				return h.article
					.attr("data-slot", "seat-summary")
					.class(cn("min-w-0 border-t-2 border-line-strong pt-3.5 text-12 leading-summary"))
					.attr("aria-label", name)
					.children(
						h.h2.class(cn("text-19 font-semibold tracking-heading")).children(name),
						...(removable.includes(seat.id)
							? [
									h.button
										.id(`remove-seat-${seat.id}`)
										.class(button({ intent: "outline", size: "small" }))
										.attr("aria-label", `Remove seat ${seat.id}`)
										.disabled(busy)
										.on("click", Message.ClickedRemove({ seat: seat.id }))
										.children("Remove"),
								]
							: []),
						h.p
							.attr("data-slot", "supply")
							.children(
								`Supply remaining: ${seat.supply.settlements} settlements, ${seat.supply.roads} roads, ${seat.supply.cities} cities.`,
							),
						...("points" in seat
							? [
									h.p.children(
										`${seat.points} public points · ${seat.playedKnights} played Knights${seat.largestArmy ? " · Largest Army (+2 points)" : ""} · Road length ${seat.roadLength}${seat.longestRoad ? " · Longest Road (+2 points)" : ""}`,
									),
								]
							: []),
						h.h3.class(cn("mt-3 text-13 font-bold")).children("Resources"),
						Option.match(holdings(setup, seat.id), {
							onSome: hand =>
								h.dl
									.class(cn("mt-1.5 mb-3 grid grid-cols-ledger"))
									.children(
										Array.flatMap(Resource.literals, resource => [
											h.dt.children(resource),
											h.dd.class(cn("tabular-nums")).children(String(hand[resource])),
										]),
									),
							onNone: () =>
								h.p
									.attr("data-slot", "hand-count")
									.children(`${"handCount" in seat ? seat.handCount : 0} cards in hand`),
						}),
						h.p
							.attr("data-slot", "owned-pieces")
							.class(cn("wrap-anywhere text-muted-strong"))
							.children(
								`Settlements: ${
									Array.join(
										Array.map(
											Array.filter(
												"settlements" in setup ? setup.settlements : setup.buildings,
												piece => piece.seat === seat.id,
											),
											piece =>
												`${"kind" in piece && piece.kind === "city" ? "city" : "settlement"} ${piece.vertex}`,
										),
										", ",
									) || "none"
								}. Roads: ${
									Array.join(
										Array.map(
											Array.filter(setup.roads, piece => piece.seat === seat.id),
											piece => piece.edge,
										),
										", ",
									) || "none"
								}.`,
							),
					)
			}),
		)
