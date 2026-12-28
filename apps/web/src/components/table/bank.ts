import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { type PileSize, pileSize } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option } from "effect"
import { landedBank } from "../../app/events/flights"
import { type Message } from "../../app/message"
import { type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { glyph } from "../ui/glyph"
import { cardPile, pileWords } from "../ui/pile"
import { cardFace } from "../ui/styles"
import { openAwards, type Races } from "./awards"

type BankInput = {
	readonly screen: Screen
	readonly seats: ReadonlyArray<Races>
	readonly h: Html.H<Message>
}

const pile = cn(
	"grid justify-items-center gap-1.25 phone:grid-flow-col phone:items-center phone:gap-1.5",
)

const pileCount = cn("text-15 leading-none font-extrabold tabular-nums")

/** The card on top, small beside those of a hand. */
const topCard = cn(
	"h-10 w-7.5 rounded-md border-2 border-white phone:h-7 phone:w-5.5 phone:rounded-sm",
)

type PileInput = {
	readonly name: string
	readonly size: PileSize
	/** How many cards it holds, or none where the rules hide that. */
	readonly count: Option.Option<number>
	readonly face: string
	readonly children: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}

const pileParts = ({ name, size, count, face, children, h }: PileInput) => [
	h.dt.children(
		cardPile({ size, face: cn(topCard, face), children, h }),
		h.span.class(cn("sr-only")).children(name),
	),
	// Where the count is hidden the cards say it all, and a screen reader hears how thick they lie.
	Option.match(count, {
		onNone: () => h.dd.class(cn("sr-only")).children(pileWords[size]),
		onSome: count => h.dd.attr("data-slot", "count").class(pileCount).children(String(count)),
	}),
]

/** The bank's side of the table: the cards it still holds, the development cards nobody has bought, and the awards nobody has won yet. */
export const bank = ({ screen: { table, ui }, seats, h }: BankInput) => {
	const { deck, piles } = table.view
	const landed = Option.map(table.view.bank, landedBank(ui.flights))

	return h.section
		.attr("data-slot", "bank")
		.attr("aria-label", "Bank")
		.class(
			cn(
				"absolute top-4 right-4.5 z-1 flex max-w-73 flex-wrap justify-end gap-x-3 gap-y-2.25 tablet:right-3 tablet:max-w-56 phone:static phone:area-bank phone:max-w-none phone:justify-center phone:gap-y-1.5 phone:self-start phone:px-2 phone:pt-1.5",
			),
		)
		.children(
			h.h2.class(cn("pt-2.25 font-bold tablet:sr-only phone:sr-only")).children("Bank"),
			h.dl
				.attr("data-slot", "piles")
				.class(cn("flex gap-1.75 tablet:gap-1.25 phone:gap-3"))
				.children(
					...Array.map(Resource.literals, resource => {
						const count = Option.map(landed, cards => cards[resource])

						return h.div
							.key(resource)
							.attr("data-resource", resource)
							.class(pile)
							.children(
								...pileParts({
									name: resource,
									// The pile grows as its cards land, where the counts can tell.
									size: Option.match(count, {
										onNone: () => piles[resource],
										onSome: count => pileSize({ pile: resource, count }),
									}),
									count,
									face: cardFace({ resource }),
									children: [glyph(h, resource)],
									h,
								}),
							)
					}),
					h.div
						.key("development")
						.attr("data-pile", "development")
						.class(pile)
						.children(
							...pileParts({
								name: "development cards",
								size: piles.development,
								count: deck,
								face: "bg-dev",
								children: [],
								h,
							}),
						),
				),
			...openAwards({ seats, flights: ui.flights, h }),
		)
}
