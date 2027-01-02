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
import { button } from "../ui/styles"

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
			place: {
				roll: "dice-roll",
				rolled: "dice-mine dice-rolled",
				mine: "dice-mine",
				west: "dice-west",
				north: "dice-north",
				east: "dice-east",
			},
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

/** How the button that rolls looks. A press keeps it down until the room has rolled. */
const rollLook = cn(
	"flex min-h-12.5 animate-paint items-center gap-4.5 rounded-2xl bg-main pt-1 pr-6 pb-1.5 pl-4 text-30 font-extrabold whitespace-nowrap text-white shadow-roll transition-press duration-120 ease-out",
	"focus-visible:outline-3 focus-visible:outline-offset-7 focus-visible:outline-focus",
	"active:translate-y-0.75 active:shadow-roll-down data-disabled:translate-y-0.75 data-disabled:shadow-roll-down",
	// On a phone it has the place that End turn takes next.
	"buttons-under-sheet phone:z-3 phone:mt-0.5 phone:mr-3.5 phone:min-h-11 phone:gap-2.5 phone:self-start phone:justify-self-end phone:area-mine phone:rounded-xl phone:pr-3.5 phone:pl-2.5 phone:text-20 phone:at-once",
)

/** The dice and the timer. On your turn the dice are first the button that rolls, and then lie over the one that ends it. */
export const diceSpot = <R = never>({ screen, place, clock, h }: DiceSpotInput<R>) => {
	const { table, ui, busy } = screen
	const turn = table.kind === "playing" ? Option.some(table.view.turn) : Option.none()
	const rolled = table.kind === "playing" ? rollOf(table.view) : Option.none()
	const dice: Dice = Option.getOrElse(ui.lastRoll, () => [6, 5] as const)
	const rolling = Option.exists(turn, ({ kind }) => kind === "awaiting-roll")
	const rolledByMe = Option.exists(rolled, ({ seat }) => seat === table.view.own.id)
	const mine = rolling ? "roll" : rolledByMe ? "rolled" : "mine"

	const lain = cn(
		inCorner,
		"inline-flex phone:pointer-events-none phone:px-2.5 phone:pb-2.5",
		rolledByMe && "phone:animate-settle",
	)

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

	const spotView = h.div
		.attr("data-slot", "dice-spot")
		.attr("data-place", place)
		.class(spot({ place: place === "mine" ? mine : place }))
		.children(
			turn.pipe(
				Option.filter(turn => turn.kind === "awaiting-roll"),
				Option.match({
					onSome: ({ roll }) =>
						pressable({
							element: h.button.key("roll").ref(RollButton).id("roll").class(rollLook),
							disabled: busy,
							onPress: Message.AttemptedTurn({ attempt: roll }),
						}).children(
							h.span
								.class(cn("inline-flex animate-ready gap-2.25 roll-dice-size phone:gap-1.75"))
								.children(...dicePair({ dice, thrown: false, h })),
							h.span
								.class(cn("animate-word phone:at-once"))
								.children("Roll", h.span.class(cn("phone:sr-only")).children(" the dice")),
						),
					onNone: () =>
						Option.match(ui.lastRoll, {
							onNone: () =>
								h.span.key("dice").class(lain).attr("aria-hidden", "true").children(lying),
							onSome: ([first, second]) =>
								h.span
									.key("dice")
									.class(lain)
									.attr("data-slot", "dice")
									.attr("role", "img")
									.attr("aria-label", `Last roll: ${first} and ${second}`)
									.children(lying),
						}),
				}),
			),
			clock,
		)

	const endTurn = turn.pipe(
		Option.filter(turn => turn.kind === "actions"),
		Option.map(({ endTurn }) =>
			pressable({
				element: h.button
					.key("end-turn")
					.id("end-turn")
					.class(
						cn(
							button({ tone: "main" }),
							"z-3 dice-mine end-turn-spot buttons-under-sheet phone:mt-0.5 phone:mr-2.5 phone:self-start phone:justify-self-end phone:area-mine phone:px-3",
						),
					),
				disabled: busy,
				onPress: Message.AttemptedTurn({ attempt: endTurn }),
			}).children("End turn"),
		),
		Option.toArray,
	)

	return [spotView, ...endTurn]
}
