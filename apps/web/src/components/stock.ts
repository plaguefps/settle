import type { Html } from "effect/ui/html"
import { standardDeck } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { type Message } from "../app/message"
import { type Table } from "../app/screen"
import { pieceColors } from "../canvas/art"
import { cn } from "../cn"
import { resourceCard } from "./styles"

const panel = cn("grid gap-1 narrow:grid-cols-stock narrow:items-center")

const title = cn("text-center text-12 font-semibold text-muted-strong narrow:text-left")

const list = cn("grid gap-1 narrow:auto-cols-fr narrow:grid-flow-col")

const count = cn("text-15 leading-tight font-bold tabular-nums")

/** A thing there are so many of, on a plain card. */
const plainCard = cn(
	"flex min-h-11 min-w-0 flex-col items-center justify-center rounded-md border border-line-strong bg-panel px-1 py-1 text-12 leading-tight",
)

/** What the bank still holds: every resource, and the development cards left to buy. */
export const bankStock = ({ table, h }: { readonly table: Table; readonly h: Html.H<Message> }) => {
	const deck = table.kind === "playing" ? table.view.deck : standardDeck().length

	return h.section
		.attr("data-slot", "bank")
		.attr("aria-label", "Bank")
		.class(panel)
		.children(
			h.h2.class(title).children("Bank"),
			h.dl.class(list).children(
				...Array.map(Resource.literals, resource =>
					h.div
						.key(resource)
						.class(resourceCard({ resource }))
						.children(
							h.dt.children(resource),
							h.dd.class(count).children(String(table.view.bank[resource])),
						),
				),
				h.div
					.key("development")
					.class(plainCard)
					.children(h.dt.children("dev cards"), h.dd.class(count).children(String(deck))),
			),
		)
}

const pieces = [
	{ name: "roads", outline: "M2 11 L20 5 L22 11 L4 17 Z" },
	{ name: "settlements", outline: "M5 20 V10 L12 4 L19 10 V20 Z" },
	{ name: "cities", outline: "M2 20 V11 H10 V7 L15.5 2 L21 7 V20 Z" },
] as const

/** The roads, settlements and cities this seat has not built yet. */
export const piecesLeft = ({
	table,
	h,
}: {
	readonly table: Table
	readonly h: Html.H<Message>
}) => {
	const seats: ReadonlyArray<Pick<(typeof table.view.seats)[number], "id" | "color" | "supply">> =
		table.view.seats

	// A view always lists its own seat.
	const { color, supply } = Option.getOrThrow(
		Array.findFirst(seats, ({ id }) => id === table.view.own.id),
	)

	return h.section
		.attr("data-slot", "pieces-left")
		.attr("aria-label", "Your pieces left to build")
		.class(panel)
		.children(
			h.h2.class(title).children("Pieces left"),
			h.dl.class(list).children(
				Array.map(pieces, ({ name, outline }) =>
					h.div
						.key(name)
						.class(plainCard)
						.children(
							h.dt
								.class(cn("flex flex-col items-center"))
								.children(
									h.svg
										.attr("viewBox", "0 0 24 22")
										.attr("aria-hidden", "true")
										.class(cn("size-6 stroke-ink"))
										.children(
											h.path
												.attr("d", outline)
												.attr("fill", pieceColors[color])
												.attr("stroke-width", "1.5")
												.attr("stroke-linejoin", "round"),
										),
									name,
								),
							h.dd.class(count).children(String(supply[name])),
						),
				),
			),
		)
}
