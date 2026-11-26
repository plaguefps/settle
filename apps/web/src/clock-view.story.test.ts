import type { Component } from "@effect/ui"
import { Story } from "@effect/ui/testing"
import { type DecisionClock, type View } from "@settle/protocol"
import { Effect, Option, type Scope } from "effect"
import { describe, expect, it } from "vite-plus/test"
import { code, frameOf, offerGame, origin, rollGame, seatedWith } from "../test/online-fixture"
import { onlineComponent } from "./application"
import { absentLines, ClockPanel, clockLines } from "./clock-view"
import { Message } from "./message"
import { describeChange, isCounting, updateOnline } from "./online"

const roll: DecisionClock = {
	decision: "roll",
	seats: ["A"],
	timer: { kind: "running", deadline: 1_000_010_000, left: 10_000 },
}

const withClocks = (version: number, clocks: ReadonlyArray<DecisionClock>): View => ({
	...frameOf({ game: rollGame, viewer: "B", version }),
	clocks,
})

const frameMessage = (view: View) => Message.ReceivedFrame({ epoch: 1, message: view })

const App = onlineComponent(updateOnline)

/** Runs a story; its end check runs when the scope closes. */
const run = (story: Effect.Effect<void, never, Scope.Scope>) => Effect.runSync(Effect.scoped(story))

/** The panel's props for the held view's `clocks`, with no absent seats. */
const panel = (clocks: ReadonlyArray<DecisionClock>) => ({ clocks, absent: [], finished: false })

/** The panel's local tick Subscription. */
const tick = "tick"

const ticked = (now: number): Component.Message<typeof ClockPanel> => ({ _tag: "Ticked", now })

/** The panel's lines for a roll clock, at its countdown. */
const lines = (countdown: Component.Model<typeof ClockPanel>) =>
	clockLines({ clocks: [roll], absent: [], countdown })

describe("clock countdown", () => {
	it("writes each public clock as plain text, the shared discard window naming every owing seat", () => {
		expect(
			clockLines({
				clocks: [
					{
						decision: "discard",
						seats: ["B", "C", "D"],
						timer: { kind: "running", deadline: 0, left: 14_200 },
					},
					{ decision: "turn", seats: ["A"], timer: { kind: "paused", left: 52_000 } },
				],
				absent: [],
				countdown: { now: 0, anchor: Option.none() },
			}),
		).toEqual([
			"Seats B, C and D to discard: 15 s left.",
			"Seat A to finish the turn: 52 s left, paused.",
		])
		expect(
			clockLines({
				clocks: [{ decision: "turn", seats: ["A"], timer: { kind: "bot" } }],
				absent: [],
				countdown: { now: 0, anchor: Option.none() },
			}),
		).toEqual(["Seat A ran out of time; the room is playing the rest of its turn."])
		expect(
			clockLines({
				clocks: [
					{ decision: "discard", seats: ["C"], timer: { kind: "bot" } },
					{ decision: "roll", seats: ["B"], timer: { kind: "running", deadline: 0, left: 9_000 } },
				],
				absent: ["C"],
				countdown: { now: 0, anchor: Option.none() },
			}),
		).toEqual(["Seat C to discard: the bot is playing.", "Seat B to roll: 9 s left."])
		expect(absentLines(["C", "D"])).toEqual([
			"Seat C is away: its turn ran out of time. A bot plays it until it joins again.",
			"Seat D is away: its turn ran out of time. A bot plays it until it joins again.",
		])
	})

	it("ticks only while a clock runs", () => {
		const waiting = seatedWith(withClocks(5, []))

		expect(isCounting(waiting)).toBe(false)
		expect(isCounting(updateOnline(waiting, frameMessage(withClocks(6, [roll]))).model)).toBe(true)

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
				expect(lines(s.model)).toEqual(["Seat A to roll: 10 s left."])
				// The local wall clock is far from the server's deadline; only elapsed time counts.
				s.subscription(tick, ticked(500))
				expect(s.model).toEqual({ now: 500, anchor: Option.some(500) })
				s.subscription(tick, ticked(3_600))
				expect(s.model).toEqual({ now: 3_600, anchor: Option.some(500) })
				expect(lines(s.model)).toEqual(["Seat A to roll: 7 s left."])
			}),
		))

	it("restarts the count from a newer view's own remaining time", () =>
		run(
			Effect.gen(function* () {
				// The parent keys the panel by the view's version and clocks, so a newer view mounts a
				// fresh panel whose anchor is its own first tick.
				const s = yield* Story.make(ClockPanel, panel([roll]))

				expect(s.model).toEqual({ now: 0, anchor: Option.none() })
				s.subscription(tick, ticked(9_000))
				expect(lines(s.model)).toEqual(["Seat A to roll: 10 s left."])
			}),
		))

	it("takes new clocks from a view of the same version and keeps its game state", () =>
		run(
			Effect.gen(function* () {
				const rearmed = withClocks(5, [roll])
				const s = yield* Story.make(App, { origin, code: Option.some(code) })

				s.given(seatedWith(withClocks(5, []))).send(frameMessage(rearmed))
				expect(s.model.held).toEqual(Option.some(rearmed))
			}),
		))

	it("takes new absent seats from a view of the same version, as when a seat joins again", () =>
		run(
			Effect.gen(function* () {
				const away: View = { ...withClocks(5, [roll]), absent: ["C"] }
				const back = withClocks(5, [roll])
				const s = yield* Story.make(App, { origin, code: Option.some(code) })

				s.given(seatedWith(withClocks(5, [roll]))).send(frameMessage(away))
				expect(s.model.held).toEqual(Option.some(away))
				s.send(frameMessage(back))
				expect(s.model.held).toEqual(Option.some(back))
			}),
		))
})

describe("room moves in the log", () => {
	const before = frameOf({ game: rollGame, viewer: "B", version: 5 }).view
	const after = frameOf({ game: rollGame, viewer: "B", version: 6 }).view

	it("says when a clock ran out and the room moved for a seat", () => {
		expect(
			describeChange({
				before: Option.some(before),
				after,
				action: Option.some({ seat: "A", kind: "end-turn", auto: true }),
				absent: [],
			}),
		).toContain("Seat A's clock ran out; the room played end-turn for it.")
		expect(
			describeChange({
				before: Option.some(before),
				after,
				action: Option.some({ seat: "A", kind: "end-turn", auto: false }),
				absent: [],
			}),
		).not.toContain("Seat A's clock ran out; the room played end-turn for it.")
	})

	it("tells an offer that expired from one the room declined for the seat it was made to", () => {
		const offered = frameOf({ game: offerGame(), viewer: "C", version: 5 }).view

		// Seat A's offer to seat B is open.
		if (offered.kind !== "playing" || offered.view.phase.kind !== "actions")
			throw new Error("Expected an open offer")

		const closed = {
			...offered,
			view: { ...offered.view, phase: { ...offered.view.phase, offer: Option.none() } },
		}

		const lines = (seat: "A" | "B") =>
			describeChange({
				before: Option.some(offered),
				after: closed,
				action: Option.some({ seat, kind: "close-trade", auto: true }),
				absent: [],
			})

		expect(lines("A")).toContain(
			"The offer from seat A to seat B expired: give 1 brick; request 1 ore. No cards moved.",
		)
		expect(lines("B")).toContain(
			"Seat B closed seat A to seat B: give 1 brick; request 1 ore. No cards moved.",
		)
	})

	it("says when the bot played for an absent seat", () => {
		expect(
			describeChange({
				before: Option.some(before),
				after,
				action: Option.some({ seat: "A", kind: "end-turn", auto: true }),
				absent: ["A"],
			}),
		).toContain("The bot played end-turn for absent seat A.")
	})
})
