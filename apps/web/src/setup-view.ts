import type { HtmlBuilder } from "foldkit/html"
import { type SetupAttempt, type SetupView, type GameView } from "@settle/game-engine"
import { type Board, Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { type Message } from "./main"

export const placementChoices = ({
	board,
	setup,
}: {
	readonly board: Board
	readonly setup: SetupView
}) => {
	const progress = setup.progress

	if (progress.kind === "complete") return []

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

export const seatSummaries = ({
	setup,
	h,
}: {
	readonly setup: SetupView | GameView
	readonly h: HtmlBuilder<Message>
}) =>
	h.section(
		[h.Class("seat-summaries"), h.AriaLabel("Seats and initial resources")],
		Array.map(setup.seats, seat =>
			h.article(
				[h.Class("seat-summary"), h.AriaLabel(`Seat ${seat.id} (${seat.color})`)],
				[
					h.h2([], [`Seat ${seat.id} (${seat.color})`]),
					h.p(
						[h.Class("supply")],
						[
							`Supply remaining: ${seat.supply.settlements} settlements, ${seat.supply.roads} roads, ${seat.supply.cities} cities.`,
						],
					),
					...("points" in seat
						? [
								h.p(
									[h.Class("score")],
									[
										`${seat.points} public points · ${seat.playedKnights} played Knights${seat.largestArmy ? " · Largest Army (+2 points)" : ""} · Road length ${seat.roadLength}${seat.longestRoad ? " · Longest Road (+2 points)" : ""}`,
									],
								),
							]
						: []),
					h.h3([], ["Resources"]),
					h.dl(
						[],
						Array.flatMap(Resource.literals, resource => [
							h.dt([], [resource]),
							h.dd([], [String(seat.hand[resource])]),
						]),
					),
					h.p(
						[h.Class("owned-pieces")],
						[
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
						],
					),
				],
			),
		),
	)
