import { SeatId } from "@settle/game-engine"
import { type ClockDecision, DecisionClock } from "@settle/protocol"
import {
	Array,
	Clock,
	Duration,
	Effect,
	Option,
	Order,
	pipe,
	Schedule,
	Schema,
	Stream,
} from "effect"
import { Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PlaySounds, StopSound } from "../../audio/player"
import { cn } from "../../lib/cn"
import { rolling } from "../ui/rolling"

const firstRunning = (clocks: ReadonlyArray<DecisionClock>) =>
	Array.findFirst(clocks, ({ timer }) => timer.kind === "running")

const runningLeft = ({ timer }: DecisionClock) =>
	timer.kind === "running" ? Option.some(timer.left) : Option.none()

const timerPart = (timer: DecisionClock["timer"]) => {
	switch (timer.kind) {
		case "running":
			// A clock the room rearmed may have the same time left as before, but not the same deadline.
			return `${timer.kind}:${timer.deadline}:${timer.left}`
		case "paused":
			return `${timer.kind}:${timer.left}`
		case "bot":
			return timer.kind
	}
}

/** One clock's part of the panel key: its decision, seats, and timer. */
const clockPart = ({ decision, seats, timer }: DecisionClock) =>
	pipe([decision, Array.join(seats, ""), timerPart(timer)], Array.join(":"))

/** What tells one set of clocks from the next. */
export const clocksKey = (clocks: ReadonlyArray<DecisionClock>) =>
	pipe(clocks, Array.map(clockPart), Array.join("|"))

const viewerRunning = (clocks: ReadonlyArray<DecisionClock>, viewer: Option.Option<SeatId>) =>
	Option.exists(viewer, seat =>
		Option.exists(firstRunning(clocks), ({ seats }) => Array.contains(seats, seat)),
	)

type SecondsLeftInput = {
	readonly clocks: ReadonlyArray<DecisionClock>
	readonly countdown: Pick<Countdown, "now" | "anchor">
}

/**
 * The time left for the decision on screen, in milliseconds. That is the first
 * running clock's, or less when another runs out before it: an offer ends with
 * the turn it was made in. A clock counts down from the `left` the room sent,
 * by the local time elapsed since `anchor`. Paused clocks and bots have no
 * countdown.
 */
const millisLeft = ({ clocks, countdown }: SecondsLeftInput): Option.Option<number> => {
	const elapsed = Option.match(countdown.anchor, {
		onNone: () => 0,
		onSome: anchor => Math.max(0, countdown.now - anchor),
	})

	return Array.match(Array.getSomes(Array.map(clocks, runningLeft)), {
		onEmpty: () => Option.none(),
		onNonEmpty: lefts => Option.some(Math.max(0, Array.min(lefts, Order.Number) - elapsed)),
	})
}

/** The whole seconds left for the decision on screen. */
export const secondsLeft = (input: SecondsLeftInput): Option.Option<number> =>
	Option.map(millisLeft(input), left => Math.ceil(left / 1000))

/** The seconds each decision but a turn gets, which fill the timer. */
const fullSeconds = {
	placement: 180,
	roll: 10,
	robber: 10,
	victim: 10,
	"free-road": 10,
	trade: 15,
	discard: 15,
} as const satisfies Record<Exclude<ClockDecision, "turn">, number>

/** How much of the timer is left, from 0 to 1. A turn with more than it began with shows it full. */
const shareLeft = (input: SecondsLeftInput, turnSeconds: number): Option.Option<number> =>
	Option.all({ left: millisLeft(input), clock: firstRunning(input.clocks) }).pipe(
		Option.map(({ left, clock: { decision } }) =>
			Math.min(1, left / 1000 / (decision === "turn" ? turnSeconds : fullSeconds[decision])),
		),
	)

/** Under this the timer says the seconds too. Before that its wedge is enough. */
const urgentSeconds = 15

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
		/** What a turn starts with at this table. */
		turnSeconds: Schema.Int,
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
	view: (h, model) => {
		const input = { clocks: h.props.clocks, countdown: model }

		return h.span
			.id("clock-status")
			.attr("role", "timer")
			.attr("aria-label", "Time left")
			.style({
				"--left": `${(100 * Option.getOrElse(shareLeft(input, h.props.turnSeconds), () => 0)).toFixed(1)}%`,
			})
			.class(
				cn(
					"wedge grid size-9.5 place-items-center rounded-full border-4 border-paper shadow-timer empty:hidden phone:area-board phone:z-3 phone:mb-2.5 phone:ml-2.5 phone:self-end phone:justify-self-start",
				),
			)
			.children(
				...secondsLeft(input).pipe(
					Option.map(seconds =>
						h.span
							.class(
								seconds > urgentSeconds
									? cn("sr-only")
									: cn(
											"block size-6 roll-seconds overflow-clip rounded-full bg-paper text-center text-14 leading-6 font-extrabold tabular-nums",
										),
							)
							.children(
								...(seconds > urgentSeconds ? [] : [rolling(h, seconds)]),
								h.span.class(cn("sr-only")).children(`${seconds}s`),
							),
					),
					Option.toArray,
				),
			)
	},
})

const sameClocks = Schema.toEquivalence(Schema.Array(DecisionClock))

const CountdownProps = Schema.Struct({
	clocks: Schema.Array(DecisionClock),
	/** What a turn starts with at this table. */
	turnSeconds: Schema.Int,
})

const CountdownModel = Schema.Struct({
	now: Schema.Finite,
	/** Which clocks it counts, and the local time it first did. */
	counted: Schema.Option(
		Schema.Struct({ clocks: Schema.Array(DecisionClock), anchor: Schema.Finite }),
	),
})

const CountdownMessage = UiSchema.TaggedEnum({
	/** The local time, in milliseconds. */
	Ticked: { now: Schema.Finite },
})

/** The count of these clocks, if it has begun. That of the ones before them says nothing about them. */
const countOf = (
	{ counted }: typeof CountdownModel.Type,
	{ clocks }: Pick<typeof CountdownProps.Type, "clocks">,
) => Option.filter(counted, counted => sameClocks(counted.clocks, clocks))

type CountdownInput = {
	readonly props: typeof CountdownProps.Type
	readonly model: typeof CountdownModel.Type
}

/** How much of the time is left, from 0 to 1. None while no clock runs. */
export const countdownLeft = ({ props, model }: CountdownInput) =>
	shareLeft(
		{
			clocks: props.clocks,
			countdown: {
				now: model.now,
				anchor: Option.map(countOf(model, props), ({ anchor }) => anchor),
			},
		},
		props.turnSeconds,
	)

/**
 * The share of the time left, for a view that draws it in its own way. Unlike the panel it keeps
 * its place when the room sends new clocks, so that what it holds is not drawn anew.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const Countdown = Html.component({
	name: "Countdown",
	props: CountdownProps,
	model: CountdownModel,
	message: CountdownMessage,
}).make({
	init: () => ({ now: 0, counted: Option.none() }),
	update: {
		Ticked: ($, { now }) =>
			$.evolve({
				now,
				counted: Option.orElse(countOf($.model, $.props), () =>
					Option.some({ clocks: $.props.clocks, anchor: now }),
				),
			}),
	},
	subscriptions: ({ props }) => [
		Option.isSome(Array.findFirst(props.clocks, runningLeft)) &&
			// New clocks tick at once, which is when their count starts.
			Subscription.make("tick", clocksKey(props.clocks), () => ticks),
	],
	parts: (p, model) => ({ left: countdownLeft({ props: p.props, model }) }),
})
