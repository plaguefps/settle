import { SeatId } from "@settle/game-engine"
import { DecisionClock } from "@settle/protocol"
import { Array, Clock, Duration, Effect, Option, Schedule, Schema, Stream } from "effect"
import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PlaySounds, StopSound } from "../audio/player"
import { cn } from "../cn"

const firstRunning = (clocks: ReadonlyArray<DecisionClock>) =>
	Array.findFirst(clocks, ({ timer }) => timer.kind === "running")

const runningLeft = ({ timer }: DecisionClock) =>
	timer.kind === "running" ? Option.some(timer.left) : Option.none()

const viewerRunning = (clocks: ReadonlyArray<DecisionClock>, viewer: Option.Option<SeatId>) =>
	Option.exists(viewer, seat =>
		Option.exists(firstRunning(clocks), ({ seats }) => Array.contains(seats, seat)),
	)

type SecondsLeftInput = {
	readonly clocks: ReadonlyArray<DecisionClock>
	readonly countdown: Pick<Countdown, "now" | "anchor">
}

/**
 * The whole seconds left to the first running clock, which is the one of the
 * decision on screen. A clock counts down from the `left` the room sent, by
 * the local time elapsed since `anchor`. Paused clocks and bots have no
 * countdown.
 */
export const secondsLeft = ({ clocks, countdown }: SecondsLeftInput): Option.Option<number> => {
	const elapsed = Option.match(countdown.anchor, {
		onNone: () => 0,
		onSome: anchor => Math.max(0, countdown.now - anchor),
	})

	return Array.findFirst(clocks, runningLeft).pipe(
		Option.map(left => Math.ceil(Math.max(0, left - elapsed) / 1000)),
	)
}

/**
 * The countdown. `now` is the latest local tick. `anchor` is the local time
 * of the first tick after this panel mounted; each clock's `left` counts down
 * from there, so a skewed local wall clock does not matter. `warned` tracks
 * whether `timer-ending` has already started for this countdown. The parent
 * keys the panel by the clocks it shows, so new clocks mount a fresh anchor.
 */
const ClockPanelModel = Schema.Struct({
	now: Schema.Finite,
	anchor: Schema.Option(Schema.Finite),
	warned: Schema.Boolean,
})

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

/**
 * The time left for the decision on screen. The room's clocks stay
 * authoritative; local ticks only redraw the text, and only while a clock
 * runs. When the viewer's own running clock reaches 5 seconds or less, this
 * panel plays `timer-ending` once and stops it if the clock expires.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const ClockPanel = Html.component({
	name: "ClockPanel",
	props: Schema.Struct({
		clocks: Schema.Array(DecisionClock),
		viewer: Schema.Option(SeatId),
	}),
	model: ClockPanelModel,
	message: ClockPanelMessage,
}).make({
	init: () => ({ now: 0, anchor: Option.none(), warned: false }),
	update: {
		Ticked: ($, { now }) => {
			const anchor = $.model.anchor.pipe(
				Option.getOrElse(() => now),
				Option.some,
			)

			const left = secondsLeft({ clocks: $.props.clocks, countdown: { now, anchor } })
			const owns = viewerRunning($.props.clocks, $.props.viewer)

			if (!$.model.warned && owns && Option.exists(left, seconds => seconds > 0 && seconds <= 5))
				return $.evolve({ now, anchor, warned: true }).run(
					PlaySounds.make({ sounds: ["timer-ending"] }),
				)

			if ($.model.warned && (!owns || Option.exists(left, seconds => seconds <= 0)))
				return $.evolve({ now, anchor, warned: false }).run(
					StopSound.make({ sound: "timer-ending" }),
				)

			return $.evolve({ now, anchor })
		},
	},
	subscriptions: ({ props }) => [
		Option.isSome(Array.findFirst(props.clocks, runningLeft)) && Subscription.make("tick", ticks),
	],
	view: (h, model) =>
		h.span
			.id("clock-status")
			.attr("role", "timer")
			.attr("aria-label", "Time left")
			.class(cn("min-w-12 text-right text-19 font-semibold tabular-nums empty:hidden"))
			.children(
				...secondsLeft({ clocks: h.props.clocks, countdown: model }).pipe(
					Option.map(seconds => `${seconds}s`),
					Option.toArray,
				),
			),
})
