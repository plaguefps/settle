import type { Html } from "@effect/ui/html"
import { type SeatId, type PlayerView } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { type Message } from "../app/message"
import { type Placement } from "../app/screen"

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
	h,
}: {
	readonly setup: Placement | PlayerView
	readonly h: Html.H<Message>
}) =>
	h.section
		.attr("data-slot", "seat-summaries")
		.class("my-6 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-6")
		.attr("aria-label", "Seats and initial resources")
		.children(
			Array.map(setup.seats, seat =>
				h.article
					.attr("data-slot", "seat-summary")
					.class("min-w-0 border-t-2 border-line-strong pt-3.5 text-[12px] leading-[1.7]")
					.attr("aria-label", `Seat ${seat.id} (${seat.color})`)
					.children(
						h.h2
							.class("text-[19px] font-semibold tracking-[-0.4px]")
							.children(`Seat ${seat.id} (${seat.color})`),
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
						h.h3.class("mt-3 text-[13px] font-bold").children("Resources"),
						Option.match(holdings(setup, seat.id), {
							onSome: hand =>
								h.dl
									.class("mt-1.5 mb-3 grid grid-cols-[1fr_auto]")
									.children(
										Array.flatMap(Resource.literals, resource => [
											h.dt.children(resource),
											h.dd.class("tabular-nums").children(String(hand[resource])),
										]),
									),
							onNone: () =>
								h.p
									.attr("data-slot", "hand-count")
									.children(`${"handCount" in seat ? seat.handCount : 0} cards in hand`),
						}),
						h.p
							.attr("data-slot", "owned-pieces")
							.class("wrap-anywhere text-[#526872]")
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
					),
			),
		)
