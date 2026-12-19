import { SeatId } from "@settle/game-engine"
import { DecisionClock } from "@settle/protocol"
import { Array, Clock, Duration, Effect, Option, Schedule, Schema, Stream } from "effect"
import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"

const owes = {
	placement: "to place a settlement and road",
	roll: "to roll",
	turn: "to finish the turn",
	robber: "to move the robber",
	victim: "to choose a victim",
	"free-road": "to place a free road",
	trade: "to answer the trade offer",
	discard: "to discard",
} as const satisfies { readonly [Decision in DecisionClock["decision"]]: string }

const seatList = (seats: ReadonlyArray<string>) =>
	seats.length === 1
		? `Seat ${Array.getUnsafe(seats, 0)}`
		: `Seats ${Array.join(seats.slice(0, -1), ", ")} and ${Array.getUnsafe(seats, seats.length - 1)}`

const seconds = (milliseconds: number) => Math.ceil(Math.max(0, milliseconds) / 1000)

/**
 * Plain text for each public clock. A running clock counts down from the
 * `left` the room sent, by the local time elapsed since `anchor`.
 */
export const clockLines = ({
	clocks,
	absent,
	bots,
	countdown,
}: {
	readonly clocks: ReadonlyArray<DecisionClock>
	readonly absent: ReadonlyArray<SeatId>
	readonly bots: ReadonlyArray<SeatId>
	readonly countdown: Countdown
}): ReadonlyArray<string> => {
	const elapsed = Option.match(countdown.anchor, {
		onNone: () => 0,
		onSome: anchor => Math.max(0, countdown.now - anchor),
	})

	return Array.map(clocks, ({ decision, seats, timer }) => {
		const who = seatList(seats)

		switch (timer.kind) {
			case "running":
				return `${who} ${owes[decision]}: ${seconds(timer.left - elapsed)} s left.`
			case "paused":
				return `${who} ${owes[decision]}: ${seconds(timer.left)} s left, paused.`
			case "bot":
				// A bot seat's or an absent seat's every decision is the bot's. Otherwise only a placement
				// or a turn is played out; every other decision is made at once.
				return Array.every(seats, seat => absent.includes(seat) || bots.includes(seat))
					? `${who} ${owes[decision]}: the bot is playing.`
					: `${who} ran out of time; the room is playing ${decision === "placement" ? "its placement" : "the rest of its turn"}.`
		}
	})
}

/** One line per absent seat: the bot plays it until its player joins again. */
export const absentLines = (absent: ReadonlyArray<SeatId>): ReadonlyArray<string> =>
	Array.map(
		absent,
		seat => `Seat ${seat} is away: its turn ran out of time. A bot plays it until it joins again.`,
	)

/**
 * The countdown. `now` is the latest local tick. `anchor` is the local time
 * of the first tick after this panel mounted; each clock's `left` counts down
 * from there, so a skewed local wall clock does not matter. The parent keys
 * the panel by the clocks it shows, so new clocks mount a fresh anchor.
 */
const ClockPanelModel = Schema.Struct({ now: Schema.Finite, anchor: Schema.Option(Schema.Finite) })

type Countdown = typeof ClockPanelModel.Type

const ClockPanelMessage = UiSchema.TaggedEnum({
	/** The local time, in milliseconds. */
	Ticked: { now: Schema.Finite },
})

/** How often a running clock's countdown text updates. */
export const countdownTick = Duration.millis(250)

const ticks = Stream.fromEffectSchedule(
	Effect.map(Clock.currentTimeMillis, now => ClockPanelMessage.Ticked({ now })),
	Schedule.spaced(countdownTick),
)

const isRunning = (clocks: ReadonlyArray<DecisionClock>) =>
	Array.some(clocks, clock => clock.timer.kind === "running")

/**
 * The absent seats and clocks of the held view as plain text. The room's
 * clocks stay authoritative; local ticks only redraw the text, and only while
 * a clock runs.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const ClockPanel = Html.component({
	name: "ClockPanel",
	props: Schema.Struct({
		clocks: Schema.Array(DecisionClock),
		absent: Schema.Array(SeatId),
		/** The seats the host gave to bots. None of them is ever away. */
		bots: Schema.Array(SeatId),
		/** A won game keeps its absent seats, but no bot plays them any more. */
		finished: Schema.Boolean,
	}),
	model: ClockPanelModel,
	message: ClockPanelMessage,
}).make({
	init: () => ({ now: 0, anchor: Option.none() }),
	update: {
		Ticked: ($, { now }) =>
			$.evolve({
				now,
				anchor: anchor =>
					anchor.pipe(
						Option.getOrElse(() => now),
						Option.some,
					),
			}),
	},
	subscriptions: ({ props }) => [isRunning(props.clocks) && Subscription.make("tick", ticks)],
	view: (h, model) =>
		h.div.id("clock-status").children(
			Array.map(
				[
					// The decision on screen comes first; the seats whose player is away follow.
					...clockLines({
						clocks: h.props.clocks,
						absent: h.props.absent,
						bots: h.props.bots,
						countdown: model,
					}),
					...(h.props.finished ? [] : absentLines(h.props.absent)),
				],
				line => h.p.children(line),
			),
		),
})
