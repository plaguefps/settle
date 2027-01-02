import { type DecisionClock, type RoomSnapshot } from "@settle/protocol"
import { Effect, Option, type Scope } from "effect"
import { Component } from "effect/ui"
import { Story } from "effect/ui/testing"
import { describe, expect, it } from "vite-plus/test"
import { code, frameOf, origin, rollGame, seatedWith } from "../../../test/fixtures/room-fixture"
import { AppNoDeps } from "../../app/application"
import { ShowNews } from "../../app/events/news"
import { Message } from "../../app/message"
import { standardSound } from "../../audio/settings"
import { standardScale } from "../../display/settings"
import { ClockPanel, clocksKey, Countdown, countdownLeft, secondsLeft } from "./clock"

const roll: DecisionClock = {
	decision: "roll",
	seats: ["A"],
	timer: { kind: "running", deadline: 1_000_010_000, left: 10_000 },
}

const withClocks = (version: number, clocks: ReadonlyArray<DecisionClock>): RoomSnapshot => ({
	...frameOf({ game: rollGame, viewer: "B", version }),
	clocks,
})

const frameMessage = (snapshot: RoomSnapshot) =>
	Message.ReceivedFrame({ epoch: 1, message: snapshot })

const App = AppNoDeps

/** Runs a story; its end check runs when the scope closes. */
const run = (story: Effect.Effect<void, never, Scope.Scope>) =>
	story.pipe(Effect.scoped, Effect.runSync)

const panel = (clocks: ReadonlyArray<DecisionClock>) => ({
	clocks,
	viewer: Option.none<"A">(),
	turnSeconds: 60,
})

/** The panel's local tick Subscription. */
const tick = "tick"

const ticked = (now: number): Component.Message<typeof ClockPanel> => ({ _tag: "Ticked", now })

/** The seconds a roll clock shows, at its countdown. */
const shown = (countdown: Component.Model<typeof ClockPanel>) =>
	secondsLeft({ clocks: [roll], countdown })

describe("clock countdown", () => {
	it("shows the first running clock, and nothing for a paused clock or a bot's", () => {
		const start = { now: 0, anchor: Option.none() }

		expect(
			secondsLeft({
				clocks: [
					{ decision: "turn", seats: ["A"], timer: { kind: "paused", left: 52_000 } },
					{
						decision: "discard",
						seats: ["B", "C", "D"],
						timer: { kind: "running", deadline: 0, left: 14_200 },
					},
				],
				countdown: start,
			}),
		).toEqual(Option.some(15))
		expect(
			secondsLeft({
				clocks: [
					{ decision: "discard", seats: ["C"], timer: { kind: "bot" } },
					{ decision: "turn", seats: ["A"], timer: { kind: "paused", left: 52_000 } },
				],
				countdown: start,
			}),
		).toEqual(Option.none())
	})

	it("gives an offer no longer than the turn it was made in", () => {
		const left = (offer: number, turn: number) =>
			secondsLeft({
				clocks: [
					{
						decision: "trade",
						seats: ["B", "C", "A"],
						timer: { kind: "running", deadline: 0, left: offer },
					},
					{ decision: "turn", seats: ["A"], timer: { kind: "running", deadline: 0, left: turn } },
				],
				countdown: { now: 3_000, anchor: Option.some(1_000) },
			})

		// A turn of ten seconds, and then one with time to spare.
		expect(left(15_000, 10_000)).toEqual(Option.some(8))
		expect(left(15_000, 60_000)).toEqual(Option.some(13))
	})

	it("ticks only while a clock runs", () => {
		run(
			Effect.gen(function* () {
				const s = yield* Story.make(ClockPanel, panel([]))

				expect(s.subscriptions).toEqual([])
				s.props(panel([roll]))
				expect(s.subscriptions).toEqual([tick])
				s.props(panel([{ ...roll, timer: { kind: "paused", left: 10_000 } }]))
				expect(s.subscriptions).toEqual([])
			}),
		)
	})

	it("counts down from the remaining time the room sent, by local time since the first tick", () =>
		run(
			Effect.gen(function* () {
				const s = yield* Story.make(ClockPanel, panel([roll]))

				// Before the first tick nothing has elapsed.
				expect(shown(s.model)).toEqual(Option.some(10))
				// The local wall clock is far from the server's deadline; only elapsed time counts.
				s.subscription(tick, ticked(500))
				expect(s.model).toEqual({ now: 500, anchor: Option.some(500), warned: false })
				s.subscription(tick, ticked(3_600))
				expect(s.model).toEqual({ now: 3_600, anchor: Option.some(500), warned: false })
				expect(shown(s.model)).toEqual(Option.some(7))
			}),
		))

	it("restarts the count from a newer view's own remaining time", () =>
		run(
			Effect.gen(function* () {
				// The parent keys the panel by the view's version and clocks, so a newer view mounts a
				// fresh panel whose anchor is its own first tick.
				const s = yield* Story.make(ClockPanel, panel([roll]))

				expect(s.model).toEqual({ now: 0, anchor: Option.none(), warned: false })
				s.subscription(tick, ticked(9_000))
				expect(shown(s.model)).toEqual(Option.some(10))
			}),
		))

	it("takes new clocks from a view of the same version and keeps its game state", () =>
		run(
			Effect.gen(function* () {
				const rearmed = withClocks(5, [roll])

				const s = yield* Story.make(App, {
					origin,
					code: Option.some(code),
					sound: standardSound,
					scale: standardScale,
					signInError: Option.none(),
				})

				s.given(seatedWith(withClocks(5, []))).send(frameMessage(rearmed))
				expect(s.model.held).toEqual(Option.some(rearmed))
			}),
		))

	it("takes new absent seats from a view of the same version, as when a seat joins again", () =>
		run(
			Effect.gen(function* () {
				const away: RoomSnapshot = { ...withClocks(5, [roll]), absent: ["C"] }
				const back = withClocks(5, [roll])

				const s = yield* Story.make(App, {
					origin,
					code: Option.some(code),
					sound: standardSound,
					scale: standardScale,
					signInError: Option.none(),
				})

				s.given(seatedWith(withClocks(5, [roll]))).send(frameMessage(away))
				expect(s.model.held).toEqual(Option.some(away))
				s.resolve(ShowNews, Component.noop)
				s.send(frameMessage(back))
				expect(s.model.held).toEqual(Option.some(back))
			}),
		))
})

describe("the share of the time left on an offer", () => {
	const offer = (left: number, turn: number = 60_000): ReadonlyArray<DecisionClock> => [
		{ decision: "trade", seats: ["B"], timer: { kind: "running", deadline: 20_000, left } },
		{ decision: "turn", seats: ["A"], timer: { kind: "running", deadline: 90_000, left: turn } },
	]

	const props = (clocks: ReadonlyArray<DecisionClock>) => ({ clocks, turnSeconds: 60 })

	const counting = (clocks: ReadonlyArray<DecisionClock>) => `tick:"${clocksKey(clocks)}"`

	const at = (now: number): Component.Message<typeof Countdown> => ({ _tag: "Ticked", now })

	it("goes on from what the room says is left when a new view comes, and not from full", () =>
		run(
			Effect.gen(function* () {
				const s = yield* Story.make(Countdown, props(offer(15_000)))

				const share = (left: number) => countdownLeft({ props: props(offer(left)), model: s.model })

				s.subscription(counting(offer(15_000)), at(1_000))
				expect(share(15_000)).toEqual(Option.some(1))
				s.subscription(counting(offer(15_000)), at(4_000))
				expect(share(15_000)).toEqual(Option.some(0.8))

				// Another player answered, and the same offer has nine seconds left.
				s.props(props(offer(9_000)))
				expect(share(9_000)).toEqual(Option.some(0.6))
				s.subscription(counting(offer(9_000)), at(4_200))
				s.subscription(counting(offer(9_000)), at(7_200))
				expect(share(9_000)).toEqual(Option.some(0.4))
			}),
		))

	it("ends with the turn, and stops while the clocks are paused", () =>
		run(
			Effect.gen(function* () {
				const short = props(offer(15_000, 3_000))

				const paused = props([
					{ decision: "trade", seats: ["B"], timer: { kind: "paused", left: 15_000 } },
				])

				const s = yield* Story.make(Countdown, short)

				expect(countdownLeft({ props: short, model: s.model })).toEqual(Option.some(0.2))
				s.props(paused)
				expect(countdownLeft({ props: paused, model: s.model })).toEqual(Option.none())
				expect(s.subscriptions).toEqual([])
			}),
		))
})
