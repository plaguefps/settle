import { Clock, Duration, Effect, Schedule, Schema, Stream } from "effect"
import { Subscription } from "foldkit"
import { Message } from "../message"

/** How often a running clock's countdown text updates. */
export const countdownTick = Duration.millis(250)

const ticks = Stream.fromEffectSchedule(
	Effect.map(Clock.currentTimeMillis, now => Message.TickedClock({ now })),
	Schedule.spaced(countdownTick),
)

/**
 * Local time for the clock countdown, only while `isCounting` says a held
 * clock runs. The room's clocks stay authoritative; this only redraws text.
 */
export const countdownTicks = <Model>(isCounting: (model: Model) => boolean) =>
	Subscription.make<Model, Message>()(entry => ({
		countdown: entry(
			{ counting: Schema.Boolean },
			{
				modelToDependencies: model => ({ counting: isCounting(model) }),
				dependenciesToStream: ({ counting }) => (counting ? ticks : Stream.empty),
			},
		),
	}))
