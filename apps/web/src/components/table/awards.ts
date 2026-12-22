import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array } from "effect"
import { cn } from "../../lib/cn"

/** Where a seat stands in both races. During placement nobody has started either. */
export type Races = {
	readonly roadLength: number
	readonly longestRoad: boolean
	readonly playedKnights: number
	readonly largestArmy: boolean
}

type Award = {
	readonly slot: string
	readonly title: string
	/** What the count is of, while the award is not this seat's. */
	readonly plain: string
	readonly from: string
	readonly heldBy: (seat: Races) => boolean
	readonly count: (seat: Races) => number
}

const awards: ReadonlyArray<Award> = [
	{
		slot: "road-length",
		title: "Longest Road",
		plain: "Road",
		from: "5 in a row",
		heldBy: seat => seat.longestRoad,
		count: seat => seat.roadLength,
	},
	{
		slot: "knights",
		title: "Largest Army",
		plain: "Knights",
		from: "3 knights",
		heldBy: seat => seat.largestArmy,
		count: seat => seat.playedKnights,
	},
]

/** An engraved plaque, which moves to whoever leads. It is not a button, so it has no side to press. */
const race = cva(
	"flex items-center justify-between gap-3 px-2.25 text-15 whitespace-nowrap phone:gap-1 phone:px-1.75 phone:text-13",
	{
		variants: {
			won: {
				true: "min-h-8 animate-set rounded-md bg-plaque font-bold text-plaque-ink shadow-plaque phone:min-h-7",
				false: "min-h-6.5 font-semibold text-faded phone:min-h-6",
			},
		},
	},
)

type RacesOfInput<M> = { readonly seat: Races; readonly h: Html.H<M> }

/** Both races of one seat. The one it leads becomes the award, worth 2 points. */
export const racesOf = <M>({ seat, h }: RacesOfInput<M>) =>
	h.ul
		.attr("aria-label", "Awards")
		.class(cn("grid min-w-34.5 gap-1.25 phone:min-w-0 phone:gap-0.5"))
		.children(
			...Array.map(awards, award => {
				const won = award.heldBy(seat)

				return h.li
					.key(`${award.slot}-${won ? "won" : "open"}`)
					.attr("data-award", won ? "won" : "open")
					.class(race({ won }))
					.children(
						h.span.children(won ? award.title : award.plain),
						h.span
							.attr("data-slot", award.slot)
							.class(cn("font-extrabold tabular-nums"))
							.children(String(award.count(seat))),
					)
			}),
		)

type OpenAwardsInput<M> = { readonly seats: ReadonlyArray<Races>; readonly h: Html.H<M> }

/** The awards nobody has won yet, which lie by the bank with what each takes. */
export const openAwards = <M>({ seats, h }: OpenAwardsInput<M>) =>
	Array.map(
		Array.filter(awards, award => !Array.some(seats, award.heldBy)),
		award =>
			h.p
				.key(award.slot)
				.attr("data-slot", "open-award")
				.class(race({ won: true }))
				.children(
					h.span.children(award.title),
					h.span.class(cn("font-medium")).children(`from ${award.from}`),
				),
	)
