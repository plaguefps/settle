import type { Component } from "effect/ui"
import { type DecisionClock, type View } from "@settle/protocol"
import { Effect, Option, type Scope } from "effect"
import { Story } from "effect/ui/testing"
import { describe, expect, it } from "vite-plus/test"
import { code, frameOf, offerGame, origin, rollGame, seatedWith } from "../../test/room-fixture"
import { AppNoDeps } from "../app/application"
import { Message } from "../app/message"
import { describeChange } from "../app/root"
import { absentLines, ClockPanel, clockLines } from "./clock"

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

const App = AppNoDeps

/** Runs a story; its end check runs when the scope closes. */
const run = (story: Effect.Effect<void, never, Scope.Scope>) =>
	story.pipe(Effect.scoped, Effect.runSync)

/** The panel's props for the held view's `clocks`, with no absent seats. */
const panel = (clocks: ReadonlyArray<DecisionClock>) => ({
	clocks,
	absent: [],
	bots: [],
	finished: false,
})

/** The panel's local tick Subscription. */
const tick = "tick"

const ticked = (now: number): Component.Message<typeof ClockPanel> => ({ _tag: "Ticked", now })

/** The panel's lines for a roll clock, at its countdown. */
const lines = (countdown: Component.Model<typeof ClockPanel>) =>
	clockLines({ clocks: [roll], absent: [], bots: [], countdown })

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
				bots: [],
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
				bots: [],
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
				bots: [],
				countdown: { now: 0, anchor: Option.none() },
			}),
		).toEqual(["Seat C to discard: the bot is playing.", "Seat B to roll: 9 s left."])

		// A bot seat's decision is the bot's from the start: its clock never ran out.
		expect(
			clockLines({
				clocks: [
					{ decision: "turn", seats: ["B"], timer: { kind: "bot" } },
					{ decision: "discard", seats: ["B", "C"], timer: { kind: "bot" } },
				],
				absent: ["C"],
				bots: ["B"],
				countdown: { now: 0, anchor: Option.none() },
			}),
		).toEqual([
			"Seat B to finish the turn: the bot is playing.",
			"Seats B and C to discard: the bot is playing.",
		])
		expect(absentLines(["C", "D"])).toEqual([
			"Seat C is away: its turn ran out of time. A bot plays it until it joins again.",
			"Seat D is away: its turn ran out of time. A bot plays it until it joins again.",
		])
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
				bots: [],
			}),
		).toContain("Seat A's clock ran out; the room played end-turn for it.")
		expect(
			describeChange({
				before: Option.some(before),
				after,
				action: Option.some({ seat: "A", kind: "end-turn", auto: false }),
				absent: [],
				bots: [],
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
				bots: [],
			})

		expect(lines("A")).toContain(
			"The offer from seat A to seat B expired: give 1 brick; request 1 ore. No cards moved.",
		)
		expect(lines("B")).toContain(
			"Seat B closed seat A to seat B: give 1 brick; request 1 ore. No cards moved.",
		)
	})

	it("says a bot seat declined an offer, not that it expired or the seat is away", () => {
		const offered = frameOf({ game: offerGame(), viewer: "C", version: 5 }).view

		// Seat A's offer to seat B is open.
		if (offered.kind !== "playing" || offered.view.phase.kind !== "actions")
			throw new Error("Expected an open offer")

		expect(
			describeChange({
				before: Option.some(offered),
				after: {
					...offered,
					view: { ...offered.view, phase: { ...offered.view.phase, offer: Option.none() } },
				},
				action: Option.some({ seat: "B", kind: "close-trade", auto: false }),
				absent: [],
				bots: ["B"],
			}),
		).toEqual([
			"The bot in seat B declined the offer from seat A: give 1 brick; request 1 ore. No cards moved.",
		])
	})

	it("logs a bot seat's own moves like any other seat's", () => {
		const change = {
			before: Option.some(before),
			after,
			action: Option.some({ seat: "A", kind: "buy-development", auto: false } as const),
			absent: [],
		}

		expect(describeChange({ ...change, bots: ["A"] })).toEqual([
			"Seat A bought a development card.",
		])
		expect(describeChange({ ...change, bots: [] })).toEqual(["Seat A bought a development card."])
	})

	it("says when the bot played for an absent seat", () => {
		expect(
			describeChange({
				before: Option.some(before),
				after,
				action: Option.some({ seat: "A", kind: "end-turn", auto: true }),
				absent: ["A"],
				bots: [],
			}),
		).toContain("The bot played end-turn for absent seat A.")
	})
})
