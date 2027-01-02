import type { PlayerView, SetupView } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Array, Match, Option } from "effect"
import { type Message } from "../../app/message"
import { TurnStatus } from "../../app/refs"
import { waitsOnViewer } from "../../app/root"
import { type Screen } from "../../app/table/screen"
import { cn } from "../../lib/cn"
import { formatCount, listed, nameFor, type Names } from "../../lib/wording"
import { paper } from "../ui/styles"

const placingText = ({ progress }: SetupView, names: Names) => {
	switch (progress.kind) {
		case "settlement":
			return "Place a settlement"
		case "road":
			return "Place a road next to it"
		case "waiting":
			return `${names(progress.seat)} is placing a ${progress.placement}`
		case "complete":
			return "The game is starting"
	}
}

/** Who won and by how much. Points from hidden cards are named, since no one saw them coming. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view and its names are read together, never piped.
export const winnerText = (view: PlayerView, names: Names) =>
	Option.match(view.winner, {
		onNone: () => "The game is over",
		onSome: ({ seat, total, hidden }) =>
			`${nameFor(view.own.id, names)(seat)} won with ${total} points${
				hidden > 0 ? `, ${hidden} from Victory Point cards` : ""
			}`,
	})

const playingText = (view: PlayerView, { ui, people: { shortNames: names } }: Screen) => {
	const { turn, own } = view

	if (turn.kind === "unavailable") return "This game cannot continue"

	return Match.value(view.phase).pipe(
		Match.discriminatorsExhaustive("kind")({
			terminal: () => winnerText(view, names),
			"free-roads": phase =>
				phase.seat === own.id ? "Place a free road" : `${names(phase.seat)} is placing free roads`,
			discarding: phase =>
				turn.kind === "discarding"
					? `Discard ${formatCount("card")(turn.required)} from your hand`
					: `${listed(Array.map(phase.owing, names))} must discard`,
			"moving-robber": phase =>
				phase.seat === own.id ? "Move the robber" : `${names(phase.seat)} is moving the robber`,
			"choosing-victim": phase =>
				phase.seat === own.id
					? "Choose who to steal from"
					: `${names(phase.seat)} is choosing who to steal from`,
			"awaiting-roll": phase =>
				phase.seat === own.id
					? "Your turn: roll the dice"
					: `${names(phase.seat)} is about to roll`,
			actions: phase =>
				Option.match(phase.offer, {
					onNone: () =>
						phase.seat !== own.id
							? `${names(phase.seat)} is playing`
							: Option.match(ui.buildKind, {
									onNone: () => "Your turn: build, trade or end your turn",
									onSome: kind => `Choose a place for your ${kind}`,
								}),
					onSome: offer => {
						if (offer.from === own.id)
							return turn.kind === "offering" && turn.confirmations.length > 0
								? "Review trade responses"
								: "Waiting for trade responses"

						if (turn.kind !== "responding") return `${names(offer.from)} is trading`

						switch (turn.current.kind) {
							case "pending":
								return `${names(offer.from)} offers a trade`
							case "accepted":
								return `Waiting for ${names(offer.from)} to confirm your trade`
							case "countered":
								return `Waiting for ${names(offer.from)} to answer your counter`
							case "declined":
								return `${names(offer.from)} is trading`
						}
					},
				}),
		}),
	)
}

const line = cva(
	"rounded-xl px-4.5 py-1.75 text-19 font-bold focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-focus phone:max-w-46 tiny:max-w-38 phone:px-3 phone:py-1.25 phone:text-15 phone:leading-tight phone:text-balance",
	{
		variants: {
			/** Whether the game waits on this seat. */
			mine: { true: "bg-ink text-white", false: "bg-paper text-soft shadow-tag" },
		},
	},
)

/** Whether the table says enough by itself: your pieces and cards are lit, or a button or a mat asks the question. */
const isPlain = ({ table, ui }: Screen) =>
	table.kind === "playing" &&
	((table.view.turn.kind === "actions" && Option.isNone(ui.buildKind)) ||
		table.view.turn.kind === "awaiting-roll" ||
		table.view.turn.kind === "discarding" ||
		table.view.turn.kind === "choosing-victim" ||
		table.view.turn.kind === "offering")

type TurnStatusInput = {
	readonly screen: Screen
	/** Whether a mat lies where the line would show. */
	readonly covered: boolean
	readonly h: Html.H<Message>
}

/**
 * One sentence on what happens now or what this seat must do, over the hand.
 * A screen reader always has it. It is out of sight when the table itself
 * shows what to do.
 */
export const turnStatus = ({ screen, covered, h }: TurnStatusInput) =>
	h.p
		.ref(TurnStatus)
		.id("turn-status")
		.attr("tabindex", String(-1))
		.attr("aria-live", "polite")
		.class(
			covered || isPlain(screen)
				? cn("sr-only")
				: cn(
						line({ mine: waitsOnViewer(screen.table) }),
						// On a phone a button has its place: Trade and End turn beside a raised piece, or the final score.
						(Option.isSome(screen.ui.buildKind) ||
							(screen.table.kind === "playing" && !screen.table.running)) &&
							"phone:sr-only",
					),
		)
		.children(
			screen.table.kind === "setup"
				? placingText(screen.table.view, screen.people.shortNames)
				: playingText(screen.table.view, screen),
		)

/** Why the last move was refused. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view, called with the parent's h as every view is.
export const turnError = ({ ui }: Screen, h: Html.H<Message>) =>
	ui.placementError.pipe(
		Option.map(text =>
			h.p
				.key("turn-error")
				.id("turn-error")
				.attr("role", "alert")
				.class(
					cn(
						paper,
						"animate-slip px-4 py-2 font-semibold text-short error-over-sheet phone:absolute phone:inset-x-0 phone:bottom-full phone:z-11 phone:mx-auto phone:mb-1 phone:w-fit",
					),
				)
				.children(text),
		),
		Option.toArray,
	)
