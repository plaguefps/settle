import type { Html } from "@effect/ui/html"
import { type SeatId, type SetupAttempt, type PlayerView } from "@settle/game-engine"
import { type Board, Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { type Message } from "../app/message"
import { type Placement } from "../app/screen"

export const placementChoices = ({
	board,
	setup,
}: {
	readonly board: Board
	readonly setup: Placement
}) => {
	const progress = setup.progress

	if (progress.kind === "complete" || progress.kind === "waiting") return []

	const targets =
		progress.kind === "settlement"
			? Array.map(progress.legalVertices, vertex => ({ kind: "settlement" as const, vertex }))
			: Array.map(progress.legalEdges, edge => ({ kind: "road" as const, edge }))

	return Array.map(targets, placement => {
		const settlement = placement.kind === "settlement"
		const id = settlement ? placement.vertex : placement.edge

		// Legal placement targets come from this board; a missing ID means mismatched projections.
		const marker = settlement
			? `V${Option.getOrThrow(Array.findFirstIndex(board.vertices, item => item.id === id)) + 1}`
			: `E${Option.getOrThrow(Array.findFirstIndex(board.edges, item => item.id === id)) + 1}`

		const adjacent = Array.filter(board.hexes, hex =>
			settlement
				? Array.some(hex.vertices, vertex => vertex === id)
				: Array.some(hex.edges, edge => edge === id),
		)

		return {
			attempt: {
				expected: progress.expected,
				seat: progress.seat,
				placement,
			} satisfies SetupAttempt,
			id,
			label: `${marker} (${id}) · ${Array.join(
				Array.map(adjacent, hex =>
					hex.face.terrain === "desert" ? "desert" : `${hex.face.terrain} ${hex.face.number}`,
				),
				", ",
			)}`,
		}
	})
}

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
		.class("seat-summaries")
		.attr("aria-label", "Seats and initial resources")
		.children(
			Array.map(setup.seats, seat =>
				h.article
					.class("seat-summary")
					.attr("aria-label", `Seat ${seat.id} (${seat.color})`)
					.children(
						h.h2.children(`Seat ${seat.id} (${seat.color})`),
						h.p
							.class("supply")
							.children(
								`Supply remaining: ${seat.supply.settlements} settlements, ${seat.supply.roads} roads, ${seat.supply.cities} cities.`,
							),
						...("points" in seat
							? [
									h.p
										.class("score")
										.children(
											`${seat.points} public points · ${seat.playedKnights} played Knights${seat.largestArmy ? " · Largest Army (+2 points)" : ""} · Road length ${seat.roadLength}${seat.longestRoad ? " · Longest Road (+2 points)" : ""}`,
										),
								]
							: []),
						h.h3.children("Resources"),
						Option.match(holdings(setup, seat.id), {
							onSome: hand =>
								h.dl.children(
									Array.flatMap(Resource.literals, resource => [
										h.dt.children(resource),
										h.dd.children(String(hand[resource])),
									]),
								),
							onNone: () =>
								h.p
									.class("hand-count")
									.children(`${"handCount" in seat ? seat.handCount : 0} cards in hand`),
						}),
						h.p.class("owned-pieces").children(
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
