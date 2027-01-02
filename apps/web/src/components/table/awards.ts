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
const plaque = cn(
	"flex min-h-8 items-center justify-between gap-3 rounded-md bg-plaque px-2.25 text-15 font-bold whitespace-nowrap text-plaque-ink shadow-plaque phone:min-h-5.5 phone:gap-1 phone:px-1.5 phone:text-13",
)

/** A race's share of the foot of a player's chip. The one they lead is engraved like its plaque. */
const race = cva(
	"flex min-h-6.5 flex-auto items-center justify-between gap-2 rounded-lg px-2 text-15 whitespace-nowrap transition-colors duration-200 phone:min-h-5.5 phone:flex-1 phone:gap-1 phone:rounded-md phone:px-1.25 phone:text-13",
	{
		variants: {
			standing: {
				won: "bg-plaque font-bold text-plaque-ink shadow-plaque",
				open: "bg-ink/5 font-semibold text-faded",
				/** On the dark chip of a player whom the game waits on. */
				openOnInk: "bg-white/10 font-semibold text-white/80",
			},
		},
	},
)

type RacesOfInput<M> = {
	readonly seat: Races
	/** Whether the chip they stand on is dark, as it is while the game waits on its player. */
	readonly active: boolean
	readonly h: Html.H<M>
}

/** Both races of one seat, along the foot of its chip. The one it leads becomes the award, worth 2 points. */
export const racesOf = <M>({ seat, active, h }: RacesOfInput<M>) =>
	h.ul
		.attr("aria-label", "Awards")
		.class(cn("flex gap-1 px-1 pb-1 phone:gap-0.5 phone:px-0.75 phone:pb-0.75"))
		.children(
			...Array.map(awards, award => {
				const won = award.heldBy(seat)

				return h.li
					.key(award.slot)
					.attr("data-race", award.card)
					.attr("data-award", won ? "won" : "open")
					.class(race({ standing: won ? "won" : active ? "openOnInk" : "open" }))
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
	h.span.class(cn(plaque, "inline-flex")).children(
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
						.class(cn(plaque, away && "invisible"))
						.children(
							h.span.children(award.title),
							h.span.class(cn("font-medium")).children(`from ${award.from}`),
						),
				]
			: []
	})
