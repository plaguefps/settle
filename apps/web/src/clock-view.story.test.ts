import { type DecisionClock, type View } from "@settle/protocol"
import { Option } from "effect"
import { given, message, model, story } from "foldkit/story"
import { describe, expect, it } from "vite-plus/test"
import { frameOf, offerGame, rollGame, seatedWith } from "../test/online-fixture"
import { absentLines, clockLines } from "./clock-view"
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

	it("counts down from the remaining time the room sent, by local time since the first tick", () => {
		story(
			updateOnline,
			given(seatedWith(withClocks(5, []))),
			model(current => expect(isCounting(current)).toBe(false)),
			message(frameMessage(withClocks(6, [roll]))),
			model(current => expect(isCounting(current)).toBe(true)),
			// The local wall clock is far from the server's deadline; only elapsed time counts.
			message(Message.TickedClock({ now: 500 })),
			message(Message.TickedClock({ now: 3_600 })),
			model(current =>
				expect(
					clockLines({
						clocks: Option.getOrThrow(current.held).clocks,
						absent: [],
						countdown: current.countdown,
					}),
				).toEqual(["Seat A to roll: 7 s left."]),
			),
			// A newer view restarts the count from its own remaining time.
			message(frameMessage(withClocks(7, [roll]))),
			message(Message.TickedClock({ now: 9_000 })),
			model(current =>
				expect(
					clockLines({
						clocks: Option.getOrThrow(current.held).clocks,
						absent: [],
						countdown: current.countdown,
					}),
				).toEqual(["Seat A to roll: 10 s left."]),
			),
		)
	})

	it("takes new clocks from a view of the same version and keeps its game state", () => {
		const rearmed = withClocks(5, [roll])

		story(
			updateOnline,
			given(seatedWith(withClocks(5, []))),
			message(frameMessage(rearmed)),
			model(current => expect(current.held).toEqual(Option.some(rearmed))),
		)
	})

	it("takes new absent seats from a view of the same version, as when a seat joins again", () => {
		const away: View = { ...withClocks(5, [roll]), absent: ["C"] }
		const back = withClocks(5, [roll])

		story(
			updateOnline,
			given(seatedWith(withClocks(5, [roll]))),
			message(frameMessage(away)),
			model(current => expect(current.held).toEqual(Option.some(away))),
			message(frameMessage(back)),
			model(current => expect(current.held).toEqual(Option.some(back))),
		)
	})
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
