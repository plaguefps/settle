import type { Html } from "effect/ui/html"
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

/** The bank's side of the table: the cards it still holds, and the awards nobody has won yet. */
export const bank = ({ screen: { table, ui }, seats, h }: BankInput) => {
	const landed = landedBank(ui.flights)(table.view.bank)

	return h.section
		.attr("data-slot", "bank")
		.attr("aria-label", "Bank")
		.class(
			cn(
				"absolute top-4 right-4.5 z-1 flex max-w-73 flex-wrap justify-end gap-x-3 gap-y-2.25 tablet:right-3 tablet:max-w-50 phone:static phone:area-bank phone:max-w-none phone:justify-center phone:self-start phone:px-2.5 phone:pt-1 phone:pb-2",
			),
		)
		.children(
			h.h2.class(cn("pt-2.25 font-bold tablet:sr-only")).children("Bank"),
			h.dl.class(cn("flex gap-1.75 tablet:gap-1.25")).children(
				...Array.map(Resource.literals, resource => {
					const left = landed[resource]

					return h.div
						.key(resource)
						.attr("data-resource", resource)
						.class(cn("grid justify-items-center gap-1.25"))
						.children(
							h.dt.children(
								h.span
									.attr("data-slot", "card")
									.class(
										cn(
											cardFace({ resource }),
											"grid h-10 w-7.5 place-items-center rounded-md border-2 border-white",
											left === 0 ? "opacity-35" : "shadow-pile",
										),
									)
									.children(glyph(h, resource)),
								h.span.class(cn("sr-only")).children(resource),
							),
							h.dd
								.attr("data-slot", "count")
								.class(cn("text-15 leading-none font-extrabold tabular-nums"))
								.children(String(left)),
						)
				}),
			),
			...openAwards({ seats, flights: ui.flights, h }),
		)
}
