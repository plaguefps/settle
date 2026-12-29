import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { type Flight } from "../../app/events/flights"
import { type AwardCard } from "../../app/events/log"
import { cn } from "../../lib/cn"

/** Where a seat stands in both races. During placement nobody has started either. */
export type Races = {
	readonly roadLength: number
	readonly longestRoad: boolean
	readonly playedKnights: number
	readonly largestArmy: boolean
}

type Award = {
	/** The plaque as it flies. */
	readonly card: AwardCard
	readonly slot: string
	readonly title: string
	/** The word before the last, which a phone has no room for beside three other seats. */
	readonly lead: string
	readonly short: string
	/** What the count is of, while the award is not this seat's. */
	readonly plain: string
	readonly from: string
	readonly heldBy: (seat: Races) => boolean
	readonly count: (seat: Races) => number
}

const awards: ReadonlyArray<Award> = [
	{
		card: "longest-road",
		slot: "road-length",
		title: "Longest Road",
		lead: "Longest ",
		short: "Road",
		plain: "Road",
		from: "5 in a row",
		heldBy: seat => seat.longestRoad,
		count: seat => seat.roadLength,
	},
	{
		card: "largest-army",
		slot: "knights",
		title: "Largest Army",
		lead: "Largest ",
		short: "Army",
		plain: "Army",
		from: "3 knights",
		heldBy: seat => seat.largestArmy,
		count: seat => seat.playedKnights,
	},
]

/** An engraved plaque, which moves to whoever leads. It is not a button, so it has no side to press. */
const race = cva(
	"flex items-center justify-between gap-3 px-2.25 text-15 whitespace-nowrap phone:gap-1 phone:px-1.5 phone:text-13",
	{
		variants: {
			won: {
				true: "min-h-8 rounded-md bg-plaque font-bold text-plaque-ink shadow-plaque phone:min-h-5.5",
				false: "min-h-6.5 font-semibold text-faded phone:min-h-5.5",
			},
		},
	},
)

type RacesOfInput<M> = {
	readonly seat: Races
	/** Whether a phone shows them side by side, under a player's name. */
	readonly abreast: boolean
	readonly h: Html.H<M>
}

/** Both races of one seat. The one it leads becomes the award, worth 2 points. */
export const racesOf = <M>({ seat, abreast, h }: RacesOfInput<M>) =>
	h.ul
		.attr("aria-label", "Awards")
		.class(
			cn(
				"grid min-w-34.5 gap-1.25 phone:min-w-0 phone:gap-0.5",
				abreast && "phone:grid-flow-col phone:gap-0",
			),
		)
		.children(
			...Array.map(awards, award => {
				const won = award.heldBy(seat)

				return h.li
					.key(award.slot)
					.attr("data-race", award.card)
					.attr("data-award", won ? "won" : "open")
					.class(race({ won }))
					.children(
						h.span.children(
							...(won
								? [h.span.class(cn("phone:sr-only")).children(award.lead), award.short]
								: [award.plain]),
						),
						h.span
							.attr("data-slot", award.slot)
							.class(cn("font-extrabold tabular-nums"))
							.children(String(award.count(seat))),
					)
			}),
		)

type PlaqueInput<M> = { readonly card: AwardCard; readonly h: Html.H<M> }

/** The plaque of an award, with its name. */
export const awardPlaque = <M>({ card, h }: PlaqueInput<M>) =>
	h.span.class(cn(race({ won: true }), "inline-flex")).children(
		...Array.map(
			Array.filter(awards, award => award.card === card),
			({ title }) => title,
		),
	)

/** A plaque on its way to whoever leads now, with the name of its award. */
export const flyingPlaque = <M>(plaque: PlaqueInput<M>) =>
	awardPlaque(plaque).class(cn("absolute inset-0 flex"))

type OpenAwardsInput<M> = {
	readonly seats: ReadonlyArray<Races>
	readonly flights: ReadonlyArray<Flight>
	readonly h: Html.H<M>
}

/**
 * The awards nobody has won yet, which lie by the bank with what each takes. One that is leaving the
 * bank, or coming back to it, keeps its room there while it is in the air.
 */
export const openAwards = <M>({ seats, flights, h }: OpenAwardsInput<M>) =>
	Array.flatMap(awards, award => {
		const flight = Array.findFirst(flights, ({ card }) => card === award.card)
		const away = Option.isSome(flight)

		const here = Option.match(flight, {
			onNone: () => !Array.some(seats, award.heldBy),
			onSome: ({ from, to }) => from.kind === "bank" || to.kind === "bank",
		})

		return here
			? [
					h.p
						.key(award.slot)
						.attr("data-slot", "open-award")
						.attr("data-race", award.card)
						.class(cn(race({ won: true }), away && "invisible"))
						.children(
							h.span.children(award.title),
							h.span.class(cn("font-medium")).children(`from ${award.from}`),
						),
				]
			: []
	})
