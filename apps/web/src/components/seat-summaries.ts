import type { PublicSeat, SeatId } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { type Message } from "../app/message"
import { pointsOf, type Screen, type Table } from "../app/screen"
import { pieceColors } from "../canvas/art"
import { cn } from "../cn"
import { tag } from "./styles"

const card = cva(
	"min-w-0 rounded-lg border-2 px-3 py-2 narrow:flex narrow:items-center narrow:gap-3 narrow:px-2 narrow:py-1",
	{ variants: { active: { true: "border-brand bg-white", false: "border-line bg-panel" } } },
)

const stat = cva("flex flex-col items-center rounded-sm px-0.5", {
	variants: { held: { true: "bg-award", false: "" } },
})

/** The seats the game waits for now. */
const activeSeats = (table: Table): ReadonlyArray<SeatId> => {
	if (table.kind === "setup")
		return table.view.progress.kind === "complete" ? [] : [table.view.progress.seat]

	const { phase } = table.view

	return phase.kind === "terminal" ? [phase.winner] : [phase.seat]
}

const tagOf = ({ table, bots, absent }: Screen, seat: SeatId) =>
	seat === table.view.own.id
		? Option.some("You")
		: bots.includes(seat)
			? Option.some("Bot")
			: absent.includes(seat)
				? Option.some("Away")
				: Option.none()

type SeatStatsTarget = { readonly handCount: number } | PublicSeat

const statsOf = (seat: SeatStatsTarget) => [
	{ slot: "cards", name: "Cards", value: seat.handCount, award: Option.none() },
	...("points" in seat
		? [
				{ slot: "development", name: "Dev", value: seat.developmentCount, award: Option.none() },
				{
					slot: "knights",
					name: "Knights",
					value: seat.playedKnights,
					award: seat.largestArmy ? Option.some("Largest Army") : Option.none(),
				},
				{
					slot: "road-length",
					name: "Road",
					value: seat.roadLength,
					award: seat.longestRoad ? Option.some("Longest Road") : Option.none(),
				},
			]
		: []),
]

type SeatSummariesInput = {
	readonly screen: Screen
	readonly h: Html.H<Message>
}

/** One compact card per seat. The seat whose turn it is stands out. */
export const seatSummaries = ({ screen, h }: SeatSummariesInput) => {
	const { table } = screen
	const active = activeSeats(table)
	const seats: ReadonlyArray<PublicSeat | (typeof table.view.seats)[number]> = table.view.seats

	return h.section
		.attr("data-slot", "seat-summaries")
		.attr("aria-label", "Players")
		.class(cn("grid auto-cols-fr grid-flow-col gap-2 narrow:grid-flow-row narrow:gap-1"))
		.children(
			Array.map(seats, seat => {
				const stats = statsOf(seat)
				const awards = Array.getSomes(Array.map(stats, ({ award }) => award))

				return h.article
					.key(seat.id)
					.attr("data-slot", "seat-summary")
					.attr("aria-label", `Seat ${seat.id}`)
					.attr("aria-current", active.includes(seat.id) ? "true" : "false")
					.class(card({ active: active.includes(seat.id) }))
					.children(
						h.div
							.class(cn("flex items-center gap-1.5 narrow:w-30 narrow:flex-wrap narrow:gap-y-0"))
							.children(
								h.span
									.class(cn("size-4.5 flex-none rounded-sm border border-ink/60"))
									.style({ backgroundColor: pieceColors[seat.color] })
									.attr("aria-hidden", "true"),
								h.h2
									.class(cn("text-15 font-semibold whitespace-nowrap"))
									.children(`Seat ${seat.id}`),
								...tagOf(screen, seat.id).pipe(
									Option.map(text => h.span.attr("data-slot", "tag").class(tag()).children(text)),
									Option.toArray,
								),
								...(table.kind === "playing" && "points" in seat
									? Option.some(pointsOf(table.view)(seat))
									: Option.none()
								).pipe(
									Option.map(points =>
										h.span
											.attr("data-slot", "points")
											.class(
												cn(
													"ml-auto text-15 font-bold whitespace-nowrap tabular-nums narrow:ml-0 narrow:text-13",
												),
											)
											.children(`${points} ${points === 1 ? "point" : "points"}`),
									),
									Option.toArray,
								),
							),
						h.dl
							.class(cn("mt-1.5 grid auto-cols-fr grid-flow-col gap-1 narrow:mt-0 narrow:flex-1"))
							.children(
								Array.map(stats, ({ slot, name, value, award }) =>
									h.div
										.class(stat({ held: Option.isSome(award) }))
										.children(
											h.dt.class(cn("order-last text-11 text-muted-strong")).children(name),
											h.dd
												.attr("data-slot", slot)
												.class(cn("text-15 leading-tight font-semibold tabular-nums"))
												.children(String(value)),
										),
								),
							),
						...(awards.length === 0
							? []
							: [
									h.p
										.attr("data-slot", "awards")
										.class(cn("mt-1 text-12 font-semibold text-award-ink narrow:sr-only"))
										.children(Array.join(awards, ", ")),
								]),
					)
			}),
		)
}
