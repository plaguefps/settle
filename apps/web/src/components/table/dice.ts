import type { Dice } from "@settle/game-engine"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { rollOf } from "../../app/events/log"
import { Message } from "../../app/message"
import { RollButton } from "../../app/refs"
import { type Place } from "../../app/table/places"
import { type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { pressable } from "../ui/pressable"
import { button, focusRing } from "../ui/styles"

const pips = {
	1: [5],
	2: [1, 9],
	3: [1, 5, 9],
	4: [1, 3, 7, 9],
	5: [1, 3, 5, 7, 9],
	6: [1, 3, 4, 6, 7, 9],
} as const satisfies Record<Dice[number], ReadonlyArray<number>>

const die = cva("die grid bg-white shadow-die", {
	variants: { thrown: { true: "animate-throw last:animate-throw-late", false: "" } },
})

type DicePairInput<M> = {
	readonly dice: Dice
	/** Whether they were just rolled, so they turn rather than lie there. */
	readonly thrown: boolean
	readonly h: Html.H<M>
}

/** Two dice, seen from above like the board. The consumer sizes them by their font. */
export const dicePair = <M>({ dice, thrown, h }: DicePairInput<M>) =>
	Array.map(dice, (value, index) =>
		h.span
			.key(String(index))
			.class(die({ thrown }))
			.children(
				...Array.map(pips[value], place =>
					h.i
						.class(cn("pip place-self-center rounded-full bg-ink"))
						.style({ gridArea: `p${place}` }),
				),
			),
	)

/** On a phone the dice lie in the board's lower right corner, where there is no sea. */
const inCorner = cn("phone:area-board phone:z-3 phone:self-end phone:justify-self-end")

const pair = cn("inline-flex gap-3 dice-size phone:gap-2")

const spot = cva(
	"dice-spot z-3 grid grid-cols-dice items-center justify-items-center gap-x-6.5 gap-y-3.5 tablet:gap-x-4 phone:contents",
	{
		variants: {
			place: { mine: "dice-mine", west: "dice-west", north: "dice-north", east: "dice-east" },
		},
	},
)

type DiceSpotInput<R> = {
	readonly screen: Screen
	/** Whose turn it is, by their place. */
	readonly place: Place
	/** The countdown of the decision on screen. */
	readonly clock: View.Content<Message, R>
	readonly h: Html.H<Message>
}

/** The dice and the timer. On your turn they are the buttons that roll and that pass the turn on. */
export const diceSpot = <R = never>({ screen, place, clock, h }: DiceSpotInput<R>) => {
	const { table, ui, busy } = screen
	const turn = table.kind === "playing" ? Option.some(table.view.turn) : Option.none()
	const rolled = table.kind === "playing" ? rollOf(table.view) : Option.none()
	const dice: Dice = Option.getOrElse(ui.lastRoll, () => [6, 5] as const)

	const lying = Option.match(rolled, {
		onNone: () =>
			h.span
				.key("waiting")
				.class(pair)
				.children(...dicePair({ dice, thrown: false, h })),
		onSome: roll =>
			h.span
				// Named by its roll, so the next one lands anew.
				.key(`${roll.seat}-${Array.join(Array.map(roll.dice, String), "")}`)
				.class(pair)
				.children(...dicePair({ dice: roll.dice, thrown: true, h })),
	})

	return h.div
		.attr("data-slot", "dice-spot")
		.attr("data-place", place)
		.class(spot({ place }))
		.children(
			turn.pipe(
				Option.filter(turn => turn.kind === "awaiting-roll"),
				Option.match({
					onSome: ({ roll }) =>
						pressable({
							element: h.button
								.key("roll")
								.ref(RollButton)
								.id("roll")
								.attr("aria-label", "Roll dice")
								.class(
									cn(
										focusRing,
										inCorner,
										"-mx-3.5 -mt-3 -mb-5 rounded-3xl px-3.5 pt-3 pb-5 transition-transform duration-160 ease-out not-data-disabled:active:scale-96 phone:m-0 phone:px-2.5 phone:pt-6 phone:pb-2.5",
									),
								),
							disabled: busy,
							onPress: Message.AttemptedTurn({ attempt: roll }),
						}).children(
							h.span
								.class(cn(pair, "animate-ready"))
								.children(...dicePair({ dice, thrown: false, h })),
						),
					onNone: () =>
						Option.match(ui.lastRoll, {
							onNone: () =>
								h.span
									.key("dice")
									.class(
										cn(inCorner, "inline-flex phone:pointer-events-none phone:px-2.5 phone:pb-2.5"),
									)
									.attr("aria-hidden", "true")
									.children(lying),
							onSome: ([first, second]) =>
								h.span
									.key("dice")
									.class(
										cn(inCorner, "inline-flex phone:pointer-events-none phone:px-2.5 phone:pb-2.5"),
									)
									.attr("data-slot", "dice")
									.attr("role", "img")
									.attr("aria-label", `Last roll: ${first} and ${second}`)
									.children(lying),
						}),
				}),
			),
			clock,
			...turn.pipe(
				Option.filter(turn => turn.kind === "actions"),
				Option.map(({ endTurn }) =>
					pressable({
						element: h.button
							.key("end-turn")
							.id("end-turn")
							.class(
								cn(
									button({ tone: "main" }),
									"absolute inset-x-0 top-full mx-auto mt-3.5 w-max buttons-under-sheet phone:static phone:area-mine phone:mx-0 phone:w-auto phone:z-3 phone:mt-0.5 phone:mr-2.5 phone:self-start phone:justify-self-end phone:px-3",
								),
							),
						disabled: busy,
						onPress: Message.AttemptedTurn({ attempt: endTurn }),
					}).children("End turn"),
				),
				Option.toArray,
			),
		)
}
