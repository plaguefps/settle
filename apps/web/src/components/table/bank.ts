import type { Html } from "effect/ui/html"
import { standardDeck } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array } from "effect"
import { landedBank } from "../../app/events/flights"
import { type Message } from "../../app/message"
import { type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { glyph } from "../ui/glyph"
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

const deckCard = cn(
	"absolute inset-0 rounded-md border-2 border-white bg-dev shadow-pile phone:rounded-sm",
)

/** The bank's side of the table: the cards it still holds, the development cards nobody has bought, and the awards nobody has won yet. */
export const bank = ({ screen: { table, ui }, seats, h }: BankInput) => {
	const landed = landedBank(ui.flights)(table.view.bank)
	const deck = table.kind === "playing" ? table.view.deck : standardDeck().length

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
			h.dl.class(cn("flex gap-1.75 tablet:gap-1.25 phone:gap-3")).children(
				...Array.map(Resource.literals, resource => {
					const left = landed[resource]

					return h.div
						.key(resource)
						.attr("data-resource", resource)
						.class(pile)
						.children(
							h.dt.children(
								h.span
									.attr("data-slot", "card")
									.class(
										cn(
											cardFace({ resource }),
											"grid h-10 w-7.5 place-items-center rounded-md border-2 border-white phone:h-7 phone:w-5.5 phone:rounded-sm",
											left === 0 ? "opacity-35" : "shadow-pile",
										),
									)
									.children(glyph(h, resource)),
								h.span.class(cn("sr-only")).children(resource),
							),
							h.dd.attr("data-slot", "count").class(pileCount).children(String(left)),
						)
				}),
				h.div
					.key("development")
					.attr("data-pile", "development")
					.class(pile)
					.children(
						h.dt.children(
							h.span
								.class(
									cn("relative block h-10 w-7.5 phone:h-7 phone:w-5.5", deck === 0 && "opacity-35"),
								)
								.children(
									...(deck > 1 ? [h.i.class(cn(deckCard, "translate-x-0.5 translate-y-0.5"))] : []),
									h.i.attr("data-slot", "card").class(deckCard),
								),
							h.span.class(cn("sr-only")).children("development cards"),
						),
						h.dd.attr("data-slot", "count").class(pileCount).children(String(deck)),
					),
			),
			...openAwards({ seats, flights: ui.flights, h }),
		)
}
