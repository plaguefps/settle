import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { type PlayerView } from "@settle/game-engine"
import { Array, Option } from "effect"
import { rollOf } from "../../app/events/log"
import { Message } from "../../app/message"
import { ActionPanel } from "../../app/refs"
import { placesFor } from "../../app/table/places"
import { screenPieces, type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { boardView } from "../board/board"
import { boardTargets } from "../board/board-targets"
import { CardChoice, playsOf } from "../hand/card-choice"
import { handFan } from "../hand/hand"
import { cardMat, type Choice, discardMat, readingMat, victimMat } from "../hand/mats"
import { pieceTray } from "../hand/tray"
import { answerBubble, type Draft, offerSlip, ownOffer, tradeMat } from "../trade/trade"
import { TradeDraft, tradeOptions } from "../trade/trade-draft"
import { button } from "../ui/styles"
import { bank } from "./bank"
import { diceSpot } from "./dice"
import { flyingCards } from "./flights"
import { finalScore } from "./score"
import { type Player, playersOf, ownSeat, seat, type Speech } from "./seats"
import { turnError, turnStatus } from "./turn-status"

type SeenInput = { readonly screen: Screen; readonly h: Html.H<Message> }

/** The roll whose tiles are lit, while the seat that rolled is still playing. */
const paidRoll = ({ table, ui }: Screen) =>
	table.kind === "playing" && Option.isSome(ui.harvest)
		? Option.map(rollOf(table.view), ({ dice: [first, second] }) => first + second)
		: Option.none()

const boardBox = ({ screen, h }: SeenInput) =>
	h.div
		.class(
			cn(
				"relative area-board board-size self-center justify-self-center",
				// The piece over a place at the top reaches over the seats.
				Option.isSome(screen.ui.tapped) && "z-5",
			),
		)
		.children(
			boardView({
				board: screen.table.board,
				pieces: screenPieces(screen),
				placed: screen.ui.placed,
				rolled: paidRoll(screen),
				h,
			}),
			boardTargets({ screen, h }),
		)

const offerOf = (view: PlayerView) =>
	view.phase.kind === "actions" ? view.phase.offer : Option.none()

type PlayingInput = SeenInput & { readonly view: PlayerView; readonly draft: Draft }

/** What a player says about the offer on the table, from their own place. */
const speechOf = ({ screen: { busy }, view, draft, h }: PlayingInput, { id }: Player) => {
	const { turn } = view

	return Option.flatMap(offerOf(view), (offer): Option.Option<Speech> => {
		// The trade mat holds the same cards, so the slip makes room for it.
		if (turn.kind === "responding")
			return offer.from === id && Option.isNone(draft.terms)
				? Option.some({
						kind: "offer",
						words: offerSlip({ offer, turn, hand: view.own.hand, draft, busy, h }),
					})
				: Option.none()

		if (turn.kind !== "offering") return Option.none()

		return Option.map(
			Array.findFirst(offer.responses, ({ seat }) => seat === id),
			entry => ({ kind: "answer", words: answerBubble({ entry, turn, draft, busy, h }) }),
		)
	})
}

/** The question on the table, if one is open: it lies over the hand until it is answered. */
const matOf = (input: PlayingInput, choice: Choice) => {
	const { screen, view, draft, h } = input
	const { busy } = screen
	const { turn, own } = view

	if (Option.isSome(choice.choice))
		return Option.some(cardMat({ choice, picked: choice.choice.value, h }))

	if (Option.isSome(choice.reading))
		return Option.some(readingMat({ choice, held: choice.reading.value, view, h }))

	if (Option.isSome(draft.terms))
		return Option.some(
			tradeMat({
				draft,
				hand: own.hand,
				...tradeOptions({ turn, offer: offerOf(view), bank: view.bank }),
				h,
			}),
		)

	switch (turn.kind) {
		case "discarding":
			return Option.some(discardMat({ screen, view, turn, h }))
		case "choosing-victim":
			return Option.some(victimMat({ turn, view, busy, h }))
		case "offering":
			return Option.map(offerOf(view), offer => ownOffer({ offer, turn, busy, h }))
		default:
			return Option.none()
	}
}

type MiddleInput<R> = SeenInput & {
	readonly mat: Option.Option<View.Content<Message, R>>
	readonly hand: View.Content<Message, R>
}

/** The middle of your side: your cards, and over them what the game asks of you. */
const middle = <R = never>({ screen, mat, hand, h }: MiddleInput<R>) => {
	const isOver = screen.table.kind === "playing" && !screen.table.running

	return h.div
		.class(
			cn(
				"pointer-events-none relative phone:static grid min-w-0 grid-cols-1 justify-items-center *:pointer-events-auto",
			),
		)
		.children(
			h.div
				.class(
					cn(
						"grid justify-items-center gap-2.5",
						Option.isSome(mat)
							? "absolute bottom-full left-1/2 z-5 mb-1 w-max -translate-x-1/2"
							: "mb-3 min-h-10 content-end",
						// On a phone the line stands beside your name, where the buttons are when it has nothing to say.
						"phone:pointer-events-none phone:absolute phone:inset-x-2.5 phone:top-0 phone:bottom-auto phone:m-0 phone:h-12 phone:w-auto phone:translate-none phone:content-center phone:justify-items-end phone:*:pointer-events-auto",
					),
				)
				.children(
					...turnError(screen, h),
					// The final score says who won while it lies over the table.
					...(isOver && screen.ui.scoreOpen
						? []
						: [turnStatus({ screen, covered: Option.isSome(mat), h })]),
					...Option.toArray(mat),
					...(isOver && !screen.ui.scoreOpen
						? [
								h.button
									.key("final-score")
									.id("final-score")
									.attr("type", "button")
									.class(button({ tone: "main" }))
									.on("click", Message.ToggledScore({ open: true }))
									.children("Final score"),
							]
						: []),
				),
			hand,
		)
}

type SidesInput<R> = SeenInput & {
	readonly speech: (player: Player) => Option.Option<Speech>
	readonly center: View.Content<Message, R>
	readonly trade: ReadonlyArray<View.Content<Message, R>>
}

/** Every player at their place round the board, and this one nearest. */
const sides = <R = never>({ screen, speech, center, trade, h }: SidesInput<R>) => {
	const { id: viewer } = screen.table.view.own
	const players = playersOf(screen)

	const placed = placesFor(
		viewer,
		Array.map(players, ({ id }) => id),
	)

	const own = Array.filter(players, ({ id }) => id === viewer)

	return h.div.class(cn("contents")).children(
		h.section
			.attr("data-slot", "seat-summaries")
			.attr("aria-label", "Players")
			.class(cn("contents"))
			.children(
				...Array.flatMap(placed, ({ seat: id, place }) =>
					place === "mine"
						? []
						: Array.map(
								Array.filter(players, player => player.id === id),
								player => seat({ player, place, speech: speech(player), h }),
							),
				),
			),
		h.div
			.ref(ActionPanel)
			.id("actions")
			.attr("role", "group")
			.attr("aria-label", "Your side of the table")
			.attr("tabindex", String(-1))
			.class(
				cn(
					"pointer-events-none area-mine z-4 phone:relative phone:z-6 grid mine-grid items-end px-5.5 pb-4.5 outline-none *:pointer-events-auto tablet:px-3 phone:content-start phone:gap-0 phone:px-2.5 phone:pb-0",
				),
			)
			.children(
				...Array.map(own, player => pieceTray({ screen, player, h })),
				center,
				...Array.map(own, player => ownSeat({ player, trade, h })),
			),
	)
}

type PlayingSidesInput = SeenInput & { readonly view: PlayerView }

/** The table while the game runs. A trade is put together from the hand and answered at the seats, so its draft wraps both. */
const playingSides = ({ screen, view, h }: PlayingSidesInput) => {
	const { at, busy } = screen
	const { turn, own } = view

	return TradeDraft(h, {
		props: {
			at,
			busy,
			hand: own.hand,
			...tradeOptions({ turn, offer: offerOf(view), bank: view.bank }),
		},
		onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
		view: draft => {
			const input = { screen, view, draft, h }

			return sides({
				screen,
				h,
				speech: player => speechOf(input, player),
				trade:
					turn.kind === "actions" && Option.isNone(draft.terms)
						? [
								draft
									.open(
										h.button
											.key("trade")
											.id("trade-open")
											.attr("type", "button")
											.class(cn(button(), "buttons-under-sheet phone:ml-auto phone:px-3")),
									)
									.children("Trade"),
							]
						: [],
				center: CardChoice(h, {
					props: {
						at,
						plays: playsOf(view),
						busy,
						beside: { turn: turn.kind, piece: screen.ui.buildKind, trade: draft.terms },
					},
					onEmit: { Submitted: ({ attempt }) => Message.AttemptedTurn({ attempt }) },
					view: choice =>
						middle({
							screen,
							mat: matOf(input, choice),
							hand: handFan({
								screen,
								draft: Option.some(draft),
								choice: Option.some(choice),
								h,
							}),
							h,
						}),
				}),
			})
		},
	})
}

type TableInput<R> = SeenInput & {
	readonly banner: View.Content<Message>
	/** The room's own controls, in the corner. */
	readonly corner: View.Content<Message>
	readonly clock: View.Content<Message, R>
}

/** The whole table in one window: the board in the middle and a player on each side of it. */
export const tableSection = <R = never>({ screen, banner, corner, clock, h }: TableInput<R>) => {
	const { table, ui } = screen
	const players = playersOf(screen)

	const active = Array.findFirst(
		placesFor(
			table.view.own.id,
			Array.map(players, ({ id }) => id),
		),
		({ seat }) => Array.some(players, player => player.id === seat && player.active),
	)

	return h.main
		.attr("aria-label", "Game")
		.class(
			cn(
				"relative grid h-dvh min-h-140 table-grid overflow-x-clip phone:h-auto phone:min-h-dvh phone:table-inset",
			),
		)
		.children(
			h.h1
				.class(cn("sr-only"))
				.children(table.kind === "setup" ? "Initial placement" : "Game in play"),
			banner,
			boardBox({ screen, h }),
			table.kind === "playing"
				? playingSides({ screen, view: table.view, h })
				: sides({
						screen,
						speech: () => Option.none(),
						trade: [],
						center: middle({
							screen,
							mat: Option.none(),
							hand: handFan({ screen, draft: Option.none(), choice: Option.none(), h }),
							h,
						}),
						h,
					}),
			diceSpot({
				screen,
				place: Option.match(active, { onNone: () => "mine", onSome: ({ place }) => place }),
				clock,
				h,
			}),
			bank({ screen, seats: players, h }),
			corner,
			flyingCards({ screen, h }),
			...(table.kind === "playing"
				? [finalScore({ view: table.view, open: ui.scoreOpen, h })]
				: []),
		)
}
