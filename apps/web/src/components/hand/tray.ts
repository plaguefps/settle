import type { Html } from "effect/ui/html"
import {
	BuildingCosts,
	type CardVector,
	DevelopmentCost,
	type PlayerTurn,
} from "@settle/game-engine"
import { cva } from "class-variance-authority"
import { Array, Option } from "effect"
import { Toggle } from "effect/ui/kit"
import { Message } from "../../app/message"
import { PieceButton } from "../../app/refs"
import { type Screen } from "../../app/table/screen"
import { pieceArt } from "../../canvas/solids"
import { covers } from "../../lib/cards"
import { cn } from "../../lib/cn"
import { type Player } from "../table/seats"
import { glyph } from "../ui/glyph"
import { pressable, unavailable } from "../ui/pressable"
import { cardFace, countChip, focusRing, held } from "../ui/styles"

/** The pieces a seat builds. */
const pieces = [
	{ kind: "road", name: "Road", supply: "roads" },
	{ kind: "settlement", name: "Settlement", supply: "settlements" },
	{ kind: "city", name: "City", supply: "cities" },
] as const

type ActionsTurn = Extract<PlayerTurn, { kind: "actions" }>

const supply = cva(
	cn(
		focusRing,
		"group relative grid w-20.5 justify-items-center rounded-2xl px-0.5 pt-1.5 pb-2 transition-press duration-160 ease-out not-data-disabled:active:scale-96 tablet:w-16.5 phone:w-auto phone:flex-1 phone:pt-1 phone:pb-1.5",
	),
	{ variants: { chosen: { true: "bg-paper shadow-lifted", false: "" } } },
)

const art = cva("h-14 w-15.5 phone:h-9.5 phone:w-10.5 transition-transform duration-200 ease-out", {
	variants: {
		state: {
			chosen: "-translate-y-2.25 scale-108 phone:-translate-y-1",
			ready: "group-hover:-translate-y-1.25",
			resting: "opacity-40 grayscale",
		},
	},
})

const supplyName = cva("text-16 font-bold phone:text-15 phone:leading-tight", {
	variants: { resting: { true: "text-faded", false: "" } },
})

/** A price as tiny cards. The cards this hand lacks are faint. */
const price = (h: Html.H<Message>, cost: CardVector, hand: CardVector) =>
	h.span.class(cn("mt-1 flex h-4 gap-px phone:mt-0.5")).children(
		h.span.class(cn("sr-only")).children(
			`costs ${Array.join(
				Array.map(held(cost), resource => `${cost[resource]} ${resource}`),
				", ",
			)}`,
		),
		...Array.flatMap(held(cost), resource =>
			Array.makeBy(cost[resource], index =>
				h.span
					.key(`${resource}-${index}`)
					.class(
						cn(
							cardFace({ resource }),
							"size-4 rounded-sm tablet:size-3",
							hand[resource] <= index && "opacity-40",
						),
					)
					.children(glyph(h, resource)),
			),
		),
	)

const left = (h: Html.H<Message>, count: number) =>
	h.span
		.class(
			cn(
				countChip,
				"absolute top-0 right-1.5 h-6.25 min-w-6.25 text-15 phone:right-2.5 phone:h-5 phone:min-w-5 phone:rounded-md phone:px-1 phone:text-13",
			),
		)
		.children(
			h.span.children(
				h.span.attr("data-slot", "left").children(String(count)),
				h.span.class(cn("sr-only")).children(" left, "),
			),
		)

const why = (h: Html.H<Message>, text: string) =>
	h.span
		.class(cn("mt-1 h-4 phone:mt-0.5 text-13 leading-none font-semibold text-faded"))
		.children(text)

type TrayInput = {
	readonly screen: Screen
	readonly player: Player
	readonly h: Html.H<Message>
}

/** What this seat may do in its own building and trading, if it is that time. */
const actionsOf = ({ table }: Screen): Option.Option<ActionsTurn> =>
	table.kind === "playing" && table.view.turn.kind === "actions"
		? Option.some(table.view.turn)
		: Option.none()

const pieceSupply = ({ screen, player, h }: TrayInput) =>
	Array.map(pieces, ({ kind, name, supply: supplyKey }) => {
		const { hand } = screen.table.view.own
		const count = player.supply[supplyKey]
		const cost = BuildingCosts[kind]
		const chosen = Option.contains(screen.ui.buildKind, kind)

		const face = (state: "chosen" | "ready" | "resting", note = price(h, cost, hand)) => [
			h.span.class(art({ state })).children(pieceArt(h, kind, player.color)),
			left(h, count),
			h.span.class(supplyName({ resting: state === "resting" })).children(name),
			note,
		]

		return Option.match(actionsOf(screen), {
			onNone: () =>
				h.div
					.key(`${kind}-lying`)
					.attr("data-piece", kind)
					.class(supply({ chosen: false }))
					.children(...face("resting")),
			onSome: turn => {
				const buildable = Array.some(turn.builds, ({ target }) => target.kind === kind)

				return Toggle(h, {
					element: h.button.key(kind).ref(PieceButton.at(kind)).id(`build-${kind}`),
					props: { pressed: chosen, disabled: screen.busy || !buildable },
					onToggle: () => Message.ClickedPiece({ kind }),
				})
					.attr("data-piece", kind)
					.class(supply({ chosen }))
					.children(
						...(buildable
							? face(chosen ? "chosen" : "ready")
							: covers(cost)(hand)
								? face("resting", why(h, count === 0 ? "none left" : "no place"))
								: face("resting")),
					)
			},
		})
	})

/** Buys a development card. The pile it comes off lies in the bank, with the count of what is left. */
const developmentCard = ({ screen, h }: TrayInput) => {
	const { table, busy } = screen
	const soldOut = table.kind === "playing" && table.view.piles.development === 0

	const face = (state: "ready" | "resting") => [
		h.span
			.class(cn("grid place-items-center", art({ state })))
			.attr("aria-hidden", "true")
			.children(
				h.i.class(
					cn(
						"aspect-card h-11.5 phone:h-8.5 phone:border-2 rounded-md border-3 border-white dev-back shadow-back",
					),
				),
			),
		h.span
			.class(supplyName({ resting: state === "resting" }))
			.children(h.span.class(cn("sr-only")).children("Development "), "Card"),
		soldOut ? why(h, "none left") : price(h, DevelopmentCost, table.view.own.hand),
	]

	return Option.match(actionsOf(screen), {
		onNone: () =>
			h.div
				.key("card-lying")
				.attr("data-piece", "development")
				.class(supply({ chosen: false }))
				.children(...face("resting")),
		onSome: turn => {
			const element = h.button
				.key("card")
				.id("buy-development")
				.attr("data-piece", "development")
				.class(supply({ chosen: false }))

			return Option.match(turn.buy, {
				onNone: () => unavailable(element).children(...face("resting")),
				onSome: attempt =>
					pressable({
						element,
						disabled: busy,
						onPress: Message.AttemptedTurn({ attempt }),
					}).children(...face("ready")),
			})
		},
	})
}

/** This seat's spare pieces and the card it may buy, each with its price. Pick a piece up, then put it on the board. */
export const pieceTray = (input: TrayInput) =>
	input.h.div
		.attr("data-slot", "tray")
		.attr("role", "group")
		.attr("aria-label", "Pieces and prices")
		.class(
			cn(
				"flex gap-1 tray-under-sheet select-none justify-self-start phone:order-1 phone:w-full phone:max-w-105 phone:justify-self-center",
			),
		)
		.children(...pieceSupply(input), developmentCard(input))
