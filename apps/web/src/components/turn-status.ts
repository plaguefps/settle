import type { PlayerView, SeatId, SetupView } from "@settle/game-engine"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array, Match, Option } from "effect"
import { type Message } from "../app/message"
import { TurnStatus } from "../app/refs"
import { waitsOnViewer } from "../app/root"
import { type Screen } from "../app/screen"
import { formatCount, nameFor } from "../app/wording"
import { cn } from "../cn"

/** Every owing seat discards at once; the status names all that still owe. */
const owingText = (owing: ReadonlyArray<SeatId>) =>
	Option.match(Array.last(owing), {
		onNone: () => "Discarding is done",
		onSome: last =>
			owing.length === 1
				? `Seat ${last} must discard`
				: `Seats ${Array.join(Array.dropRight(owing, 1), ", ")} and ${last} must discard`,
	})

const placingText = ({ progress }: SetupView) => {
	switch (progress.kind) {
		case "settlement":
			return "Place a settlement"
		case "road":
			return "Place a road next to it"
		case "waiting":
			return `Seat ${progress.seat} is placing a ${progress.placement}`
		case "complete":
			return "The game is starting"
	}
}

/** Who won and by how much. Points from hidden cards are named, since no one saw them coming. */
export const winnerText = (view: PlayerView) =>
	Option.match(view.winner, {
		onNone: () => "The game is over",
		onSome: ({ seat, total, hidden }) =>
			`${nameFor(view.own.id)(seat)} won with ${total} points${
				hidden > 0 ? `, ${hidden} from Victory Point cards` : ""
			}`,
	})

const playingText = (view: PlayerView, { ui }: Screen) => {
	const { turn, own } = view

	if (turn.kind === "unavailable") return "This game cannot continue"

	return Match.value(view.phase).pipe(
		Match.discriminatorsExhaustive("kind")({
			terminal: () => winnerText(view),
			"free-roads": phase =>
				phase.seat === own.id ? "Place a free road" : `Seat ${phase.seat} is placing free roads`,
			discarding: phase =>
				turn.kind === "discarding"
					? `Discard ${formatCount("card")(turn.required)} from your hand`
					: owingText(phase.owing),
			"moving-robber": phase =>
				phase.seat === own.id ? "Move the robber" : `Seat ${phase.seat} is moving the robber`,
			"choosing-victim": phase =>
				phase.seat === own.id
					? "Choose who to steal from"
					: `Seat ${phase.seat} is choosing who to steal from`,
			"awaiting-roll": phase =>
				phase.seat === own.id ? "Your turn: roll the dice" : `Seat ${phase.seat} is about to roll`,
			actions: phase =>
				Option.match(phase.offer, {
					onNone: () =>
						phase.seat !== own.id
							? `Seat ${phase.seat} is playing`
							: Option.match(ui.buildKind, {
									onNone: () => "Your turn: build, trade or end your turn",
									onSome: kind => `Choose a place for your ${kind}`,
								}),
					onSome: offer => {
						if (offer.from === own.id)
							return turn.kind === "offering" && turn.confirmations.length > 0
								? "Review trade responses"
								: "Waiting for trade responses"

						if (turn.kind !== "responding") return `Seat ${offer.from} is trading`

						switch (turn.current.kind) {
							case "pending":
								return `Seat ${offer.from} offers a trade`
							case "accepted":
								return `Waiting for Seat ${offer.from} to confirm your trade`
							case "countered":
								return `Waiting for Seat ${offer.from} to answer your counter`
							case "declined":
								return `Seat ${offer.from} is trading`
						}
					},
				}),
		}),
	)
}

const bar = cva(
	"flex min-h-14 items-center gap-4 rounded-lg border px-4 py-2 narrow:gap-3 narrow:px-3",
	{
		variants: {
			/** Whether the game waits on this seat. */
			mine: {
				true: "border-brand bg-brand text-cream",
				false: "border-line bg-panel text-ink",
			},
		},
	},
)

const die = cn(
	"grid size-8 place-items-center rounded-md border border-ink bg-white text-17 font-bold text-ink",
)

type TurnStatusInput<R> = {
	readonly screen: Screen
	/** The countdown of the decision on screen. */
	readonly clock: View.Content<Message, R>
	readonly h: Html.H<Message>
}

/**
 * One sentence on what happens now or what this seat must do, with the last
 * dice and the time left. It stands out while the game waits on this seat.
 */
export const turnStatus = <R = never>({ screen, clock, h }: TurnStatusInput<R>) => {
	const { table, ui } = screen

	return h.div
		.attr("data-slot", "status-bar")
		.class(bar({ mine: waitsOnViewer(table) }))
		.children(
			h.div.class(cn("min-w-0 flex-1")).children(
				h.p
					.ref(TurnStatus)
					.id("turn-status")
					.attr("tabindex", String(-1))
					.attr("aria-live", "polite")
					.class(
						cn(
							"text-19 leading-tight font-semibold focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-warning narrow:text-17",
						),
					)
					.children(
						table.kind === "setup" ? placingText(table.view) : playingText(table.view, screen),
					),
				...ui.placementError.pipe(
					Option.map(text =>
						h.p
							.id("turn-error")
							.attr("role", "alert")
							.class(cn("mt-1 w-fit rounded-sm bg-danger-soft px-1.5 py-0.5 text-14 text-danger"))
							.children(text),
					),
					Option.toArray,
				),
			),
			...ui.lastRoll.pipe(
				Option.map(([first, second]) =>
					h.div
						.attr("data-slot", "dice")
						.attr("role", "img")
						.attr("aria-label", `Last roll: ${first} and ${second}`)
						.class(cn("flex gap-1"))
						.children(
							h.span.class(die).children(String(first)),
							h.span.class(die).children(String(second)),
						),
				),
				Option.toArray,
			),
			clock,
		)
}
