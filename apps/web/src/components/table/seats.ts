import type { PublicSeat, SeatId } from "@settle/game-engine"
import type { SeatColor } from "@settle/protocol"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { arrivingAt, type FlightCard, isAward, isDevelopment } from "../../app/events/flights"
import { type AwardCard } from "../../app/events/log"
import { Message } from "../../app/message"
import { type Place } from "../../app/table/places"
import { othersOf, pointsOf, type Screen, type Table } from "../../app/table/screen"
import { pieceArt } from "../../canvas/solids"
import { cn } from "../../lib/cn"
import { nameFor } from "../../lib/wording"
import { pressable } from "../ui/pressable"
import { seatMark } from "../ui/seat-mark"
import { seatName } from "../ui/seat-name"
import { countChip, focusRing } from "../ui/styles"
import { swapSign } from "../ui/swap-sign"
import { racesOf, type Races } from "./awards"

/** One player as the table shows them, in placement and in play alike. */
export type Player = Races & {
	readonly id: SeatId
	readonly color: SeatColor
	readonly name: string
	readonly isNamed: boolean
	readonly picture: Option.Option<string>
	/** Whether the game waits on this seat. */
	readonly active: boolean
	readonly mark: Option.Option<"Bot" | "Away">
	readonly points: number
	readonly cards: number
	/** How many cards a seven lets a player keep. */
	readonly cardLimit: number
	readonly development: number
	/** Pieces not yet on the board. */
	readonly supply: PublicSeat["supply"]
	/** Whether you block their trade offers. None where nobody trades. */
	readonly block: Option.Option<boolean>
	/** The cards the roll of this turn just paid, and the roll that names it. */
	readonly gain: Option.Option<Gain>
}

type Gain = { readonly at: number; readonly count: number }

/** The seats the game waits for now. */
const activeSeats = (table: Table): ReadonlyArray<SeatId> => {
	if (table.kind === "setup")
		return table.view.progress.kind === "complete" ? [] : [table.view.progress.seat]

	const { phase } = table.view

	switch (phase.kind) {
		case "terminal":
			return [phase.winner]
		case "discarding":
			return phase.owing
		default:
			return [phase.seat]
	}
}

/** Every player, in roster order. */
export const playersOf = ({
	table,
	bots,
	absent,
	blocked,
	people,
	cardLimit,
	ui,
}: Screen): ReadonlyArray<Player> => {
	const active = activeSeats(table)
	const name = nameFor(table.view.own.id, people.names)

	/** How many cards of each back are still on their way to a seat. */
	const arriving = (seat: SeatId) => {
		const flights = arrivingAt({ flights: ui.flights, seat })

		const count = (kind: (card: FlightCard) => boolean) =>
			Array.filter(flights, ({ card }) => kind(card)).length

		const development = count(isDevelopment)

		return { development, cards: flights.length - development - count(isAward) }
	}

	/** Whether a plaque has yet to reach the seat that won it. */
	const awaits = (seat: SeatId, award: AwardCard) =>
		Array.some(arrivingAt({ flights: ui.flights, seat }), ({ card }) => card === award)

	/** Whether the tiles still owe a seat cards. A trade that lands later is no part of the roll. */
	const owed = (seat: SeatId) =>
		Array.some(arrivingAt({ flights: ui.flights, seat }), ({ from }) => from.kind === "hex")

	const shared = (id: SeatId) => ({
		name: name(id),
		color: people.color(id),
		isNamed: people.isNamed(id),
		picture: people.picture(id),
		cardLimit,
		active: active.includes(id),
		mark: bots.includes(id)
			? Option.some("Bot" as const)
			: absent.includes(id)
				? Option.some("Away" as const)
				: Option.none(),
		block:
			table.kind === "playing" && table.running && id !== table.view.own.id
				? Option.some(blocked.includes(id))
				: Option.none(),
		// It adds up the cards once the last of them has landed.
		gain: Option.flatMap(owed(id) ? Option.none() : ui.harvest, ({ at, gains }) =>
			Array.findFirst(gains, ({ seat }) => seat === id).pipe(
				Option.map(({ count }) => ({ at, count })),
			),
		),
	})

	if (table.kind === "setup")
		return Array.map(table.view.seats, ({ id, handCount, supply }) => ({
			...shared(id),
			id,
			supply,
			cards: Math.max(0, handCount - arriving(id).cards),
			development: 0,
			// During placement every point is a settlement on the board.
			points: Array.filter(table.view.settlements, ({ seat }) => seat === id).length,
			roadLength: 0,
			longestRoad: false,
			playedKnights: 0,
			largestArmy: false,
		}))

	return Array.map(table.view.seats, seat => ({
		...shared(seat.id),
		id: seat.id,
		supply: seat.supply,
		cards: Math.max(0, seat.handCount - arriving(seat.id).cards),
		development: Math.max(0, seat.developmentCount - arriving(seat.id).development),
		points: pointsOf(table.view)(seat),
		roadLength: seat.roadLength,
		longestRoad: seat.longestRoad && !awaits(seat.id, "longest-road"),
		playedKnights: seat.playedKnights,
		largestArmy: seat.largestArmy && !awaits(seat.id, "largest-army"),
	}))
}

const nameTag = cva(
	"relative inline-flex min-h-9.5 items-center gap-2 rounded-xl py-0.5 pr-1.5 pl-2.75 text-18 font-bold shadow-tag transition-colors duration-200 phone:min-h-8 phone:gap-1.5 phone:rounded-lg phone:pr-1 phone:pl-1.75 phone:text-15",
	{
		variants: {
			active: { true: "bg-ink text-white", false: "bg-paper" },
			/** On a phone the others sit side by side, each on a tag of the same size, with their name under their picture and points. */
			other: {
				true: "phone:name-under phone:w-full phone:max-w-36 phone:gap-y-1 phone:px-1.5 phone:pt-1.25 phone:pb-1.5",
				false: "",
			},
		},
	},
)

const pointsChip = cva(
	"grid h-7 min-w-7 place-items-center rounded-lg px-1.5 phone:h-6 phone:min-w-6 phone:justify-self-start phone:rounded-md phone:px-1 font-extrabold tabular-nums",
	{ variants: { active: { true: "bg-white/15", false: "bg-ink/7" } } },
)

/** What the roll just paid a seat, for as long as it takes to read. */
const gainBadge = (h: Html.H<Message>, { gain }: Player, place: string) =>
	gain.pipe(
		Option.map(({ at, count }) =>
			h.span
				.key(`gain-${at}`)
				.attr("data-slot", "gain")
				.class(
					cn(
						"absolute top-0 -left-2 z-1 animate-gain rounded-lg bg-gain px-2.5 py-0.5 text-20 font-extrabold text-white phone:px-1.5 phone:text-17",
						place,
					),
				)
				.children(`+${count}`),
		),
		Option.toArray,
	)

const blockChip = cva(
	"grid size-8 place-items-center rounded-lg laptop:size-7 phone:size-6 phone:rounded-md",
	{
		variants: {
			blocked: {
				true: "bg-short text-white outline-2 outline-white",
				false: "opacity-55 transition-opacity duration-160 group-hover:opacity-100",
			},
		},
	},
)

/** Whether trades come through, as every button that blocks them shows it. */
const blockSign = (h: Html.H<Message>, blocked: boolean) =>
	h.span
		.class(blockChip({ blocked }))
		.children(
			h.span.class(cn("grid *:size-5 phone:*:size-4.5")).children(swapSign({ struck: blocked, h })),
		)

/** Stops a player's offers from reaching you, or lets them through again. A finger has more room than it shows. */
const blockToggle = (h: Html.H<Message>, { id, name, block }: Player) =>
	block.pipe(
		Option.map(blocked => {
			const words = `${blocked ? "Unblock" : "Block"} ${name}'s trades`

			return pressable({
				element: h.button
					.key("block")
					.id(`block-${id}`)
					.attr("aria-label", words)
					.attr("title", words)
					.class(
						cn(
							focusRing,
							"group -m-1.5 grid size-11 flex-none place-items-center rounded-xl transition-press duration-120 ease-out active:scale-94 laptop:-m-2 phone:-m-2.5",
						),
					),
				disabled: false,
				onPress: Message.BlockedTrades({ seats: [id], blocked: !blocked }),
			}).children(blockSign(h, blocked))
		}),
		Option.toArray,
	)

type BlockAllInput = {
	readonly screen: Screen
	/** Whether the button that starts a trade is beside it. */
	readonly beside: boolean
	readonly h: Html.H<Message>
}

/**
 * Stops everyone's offers from reaching you, or lets them all through again. It has the sign of the
 * button at each player's place. Beside the button that starts a trade there is room for the sign
 * alone, and none where the dice lie close by or on a phone: nobody can make you an offer then.
 */
export const blockAll = ({ screen: { table, blocked }, beside, h }: BlockAllInput) => {
	if (table.kind !== "playing" || !table.running) return []

	const seats = othersOf(table.view)
	const all = Array.every(seats, seat => blocked.includes(seat))
	const words = `${all ? "Unblock" : "Block"} all trades`

	return [
		pressable({
			element: h.button
				.key("block-all")
				.id("block-all")
				.attr("title", words)
				.class(
					cn(
						focusRing,
						"group buttons-under-sheet relative inline-flex min-h-11 flex-none items-center gap-1.5 rounded-xl bg-paper text-16 font-bold whitespace-nowrap shadow-tag transition-press duration-120 ease-out active:scale-97 phone:min-h-8 phone:rounded-lg phone:p-1 phone:after:absolute phone:after:-inset-1.5",
						beside ? "px-1.5 laptop:hidden tablet:inline-flex phone:hidden" : "pr-3.5 pl-1.5",
					),
				),
			disabled: false,
			onPress: Message.BlockedTrades({ seats, blocked: !all }),
		}).children(
			blockSign(h, all),
			h.span.class(cn(beside ? "sr-only" : "phone:sr-only")).children(words),
		),
	]
}

/** A player's name in their paint, and their points. It turns dark while the game waits on them. */
const tag = (h: Html.H<Message>, player: Player, other: boolean) =>
	h.div.class(nameTag({ active: player.active, other })).children(
		seatMark({ color: player.color, picture: player.picture, over: false, h }),
		h.h2
			.class(
				cn(
					"font-bold",
					other &&
						"phone:name-lines phone:order-last phone:col-span-full phone:text-center phone:text-14",
					other && player.isNamed && "tag-name",
				),
			)
			// Its mark and its button take some of the room, except on a phone, where they lie over the edge.
			.style({
				"--beside": `${(Option.isSome(player.mark) ? 48 : 0) + (Option.isSome(player.block) ? 40 : 0)}px`,
			})
			.children(...seatName({ name: player.name, h })),
		...player.mark.pipe(
			Option.map(mark =>
				h.span
					.attr("data-slot", "tag")
					.class(
						cn(
							"text-15 font-medium opacity-75",
							mark === "Bot"
								? "phone:sr-only"
								: "phone:absolute phone:-top-2.5 phone:left-1 phone:rounded-md phone:bg-ink phone:px-1.25 phone:text-12 phone:text-white phone:opacity-100",
						),
					)
					.children(mark),
			),
			Option.toArray,
		),
		h.span
			.attr("data-slot", "points")
			.class(pointsChip({ active: player.active }))
			.children(
				h.span.children(
					String(player.points),
					h.span.class(cn("sr-only")).children(player.points === 1 ? " point" : " points"),
				),
			),
		...blockToggle(h, player),
	)

/** Enough card backs for any hand. `Array.makeBy(0)` still makes one, so a hand takes from these. */
const slots = Array.makeBy(95, index => index)

const back = cva(
	"back-fan absolute bottom-3 aspect-card h-12.5 rounded-md border-3 border-white shadow-back transition-transform duration-300 ease-out phone:bottom-1 phone:h-8 phone:rounded-sm phone:border-2",
	{ variants: { development: { true: "dev-back", false: "bg-back" } } },
)

const backCount = cn(
	countChip,
	"absolute h-6 min-w-6 text-15 phone:h-5.25 phone:min-w-5.25 phone:text-13",
)

type CountInput = {
	readonly slot: string
	readonly value: number
	readonly noun: string
	readonly tone: string
	readonly h: Html.H<Message>
}

/** A count of card backs. With none there is nothing to count, so only a screen reader hears it. */
const cardCount = ({ slot, value, noun, tone, h }: CountInput) =>
	h.span
		.key(slot)
		.class(value === 0 ? cn("sr-only") : tone)
		.children(
			h.span.attr("data-slot", slot).children(String(value)),
			h.span.class(cn("sr-only")).children(` ${noun}`),
		)

/** Another player's hand, as its backs show it: how many cards, and how many of them are development cards. */
const backs = (h: Html.H<Message>, { cards, development, cardLimit }: Player) =>
	h.div
		.attr("data-slot", "backs")
		.class(cn("relative h-16.5 w-30 phone:-mb-2.5 phone:h-9.5 phone:w-22"))
		.style({ "--total": String(cards + development) })
		.children(
			...Array.map(Array.take(slots, cards), index =>
				h.i
					.key(`card-${index}`)
					.class(back({ development: false }))
					.style({ "--index": String(index) }),
			),
			...Array.map(Array.take(slots, development), index =>
				h.i
					.key(`development-${index}`)
					.class(back({ development: true }))
					.style({ "--index": String(cards + index) }),
			),
			cardCount({
				slot: "cards",
				value: cards,
				noun: "cards",
				// A seven takes half of more than the limit.
				tone: cn(
					backCount,
					"top-0 right-0.5 bg-back-low phone:-right-0.5",
					cards > cardLimit && "bg-main",
				),
				h,
			}),
			cardCount({
				slot: "development",
				value: development,
				noun: "development cards",
				tone: cn(
					backCount,
					"top-7 -right-1.5 bg-dev-low phone:top-0 phone:right-auto phone:-left-1",
				),
				h,
			}),
		)

/** The pieces a seat builds, as the tray and each place list them. */
export const pieces = [
	{ kind: "road", name: "Road", supply: "roads" },
	{ kind: "settlement", name: "Settlement", supply: "settlements" },
	{ kind: "city", name: "City", supply: "cities" },
] as const

/** The pieces a player has yet to build, as they lie in front of them. */
const spares = (h: Html.H<Message>, { color, supply }: Player) =>
	h.ul
		.attr("data-slot", "pieces-left")
		.attr("aria-label", "Pieces left")
		.class(cn("mt-1 flex gap-2 tablet:gap-1 phone:mt-0.5 phone:gap-0.5"))
		.children(
			...Array.map(pieces, piece => {
				const left = supply[piece.supply]

				return h.li
					.key(piece.kind)
					.class(cn("flex items-center gap-px text-17 font-extrabold tabular-nums phone:text-14"))
					.children(
						h.span
							.class(cn("h-7.25 w-8 phone:h-5 phone:w-5.5", left === 0 && "opacity-35 grayscale"))
							.children(pieceArt(h, piece.kind, color)),
						h.span.class(cn(left === 0 && "text-short")).children(String(left)),
						h.span.class(cn("sr-only")).children(` ${piece.supply}`),
					)
			}),
		)

const seatAt = cva(
	"relative grid justify-items-center self-center justify-self-center phone:w-full phone:self-end phone:px-0.75 z-2",
	{
		variants: {
			place: {
				west: "area-west grow-east",
				north: "area-north tablet:-translate-x-8.5",
				east: "area-east grow-west",
			},
		},
	},
)

const setting = cva(
	"relative grid w-full justify-items-center gap-1 p-1.5 phone:gap-0.5 phone:p-0.5",
	{
		variants: {
			place: {
				west: "",
				north:
					"grid-flow-col items-center gap-4 laptop:gap-1.5 tablet:gap-1 phone:grid-flow-row phone:gap-0.5",
				east: "",
			},
		},
	},
)

type SeatInput = {
	readonly player: Player
	readonly place: Exclude<Place, "mine">
	readonly h: Html.H<Message>
}

/** Another player's place: their cards, points, spare pieces and awards, all in sight as at a real table. */
export const seat = ({ player, place, h }: SeatInput) =>
	h.article
		.key(player.id)
		.id(`seat-${player.id}`)
		.attr("data-slot", "seat-summary")
		.attr("data-place", place)
		.attr("aria-label", player.name)
		.attr("aria-current", player.active ? "true" : "false")
		.class(seatAt({ place }))
		.children(
			h.div
				.class(setting({ place }))
				.children(
					backs(h, player),
					tag(h, player, true),
					spares(h, player),
					racesOf({ seat: player, abreast: true, h }),
					...gainBadge(h, player, cn("phone:left-1/2 phone:-ml-14")),
				),
		)

type OwnSeatInput<R> = {
	readonly player: Player
	/** The button that starts a trade, when this seat may. */
	readonly trade: ReadonlyArray<View.Content<Message, R>>
	/** The button that blocks every trade, while there is a game to trade in. */
	readonly block: ReadonlyArray<View.Content<Message>>
	readonly h: Html.H<Message>
}

/** Your own points and awards. Your cards and pieces lie open beside them. */
export const ownSeat = <R = never>({ player, trade, block, h }: OwnSeatInput<R>) =>
	h.article
		.id(`seat-${player.id}`)
		.attr("data-slot", "seat-summary")
		.attr("aria-label", "You")
		.attr("aria-current", player.active ? "true" : "false")
		.class(
			cn(
				"relative flex flex-col-reverse items-start gap-3.5 self-end justify-self-start pb-1.5 pl-6.5 laptop:pl-2.5 phone:pointer-events-none phone:-order-1 phone:min-h-12 phone:w-full phone:flex-row phone:items-center phone:gap-1.5 phone:p-0 phone:pr-25 phone:*:pointer-events-auto",
			),
		)
		.children(
			// It says "You", which always fits.
			tag(h, player, false),
			racesOf({ seat: player, abreast: false, h }),
			h.div
				.key("trades")
				.class(cn("flex items-center gap-2 phone:contents"))
				.children(...block, ...trade),
			...gainBadge(h, player, cn("phone:-top-2.5 phone:left-0.5")),
		)
