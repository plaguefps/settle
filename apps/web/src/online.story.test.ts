import { type PlayerView } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { type View } from "@settle/protocol"
import { Array, Option, Record, String as Str } from "effect"
import { Command, given, message, model, story } from "foldkit/story"
import { describe, expect, it } from "vite-plus/test"
import { purchaseGame } from "../test/game-fixture"
import { code, frameOf, origin, rollGame, seatedWith } from "../test/online-fixture"
import { Message } from "./main"
import {
	ClaimSeat,
	describeChange,
	initOnline,
	offersJoin,
	updateOnline,
	type OnlineModel,
} from "./online"

const frame = (version: number, viewer: "A" | "B" | "C" = "A"): View =>
	frameOf({ game: rollGame, viewer, version })

const holding = (version: number): OnlineModel => seatedWith(frame(version))

const rollOf = (view: View) => {
	// The fixture opens on seat A's roll; any other turn invalidates it.
	if (view.view.kind !== "playing" || view.view.view.turn.kind !== "awaiting-roll")
		throw new Error("Expected seat A to roll")

	return view.view.view.turn.roll
}

/** Folds messages through update, collecting each Command's name and args. */
const run = (start: OnlineModel, messages: ReadonlyArray<Message>) =>
	Array.reduce(
		messages,
		{
			model: start,
			commands: Array.empty<{ readonly name: string; readonly args: unknown }>(),
		},
		(state, next) => {
			const result = updateOnline(state.model, next)

			return {
				model: result.model,
				commands: [
					...state.commands,
					...Array.map(result.commands ?? [], command => ({
						name: command.name,
						args: command.args,
					})),
				],
			}
		},
	)

const names = (commands: ReadonlyArray<{ readonly name: string }>) =>
	Array.map(commands, command => command.name)

const frameMessage = (epoch: number, view: View) => Message.ReceivedFrame({ epoch, message: view })

describe("online views", () => {
	it("starts by connecting to an invite link and holds no game of its own", () => {
		const fresh = initOnline({ origin, code: Option.some(code) })
		expect(fresh.connection).toEqual({ kind: "connecting", epoch: 1, attempt: 0, seated: false })
		expect(fresh.held).toEqual(Option.none())
		expect(Record.keys(fresh)).not.toContain("session")
	})

	it("replaces the held view with a pushed newer view", () => {
		story(
			updateOnline,
			given(holding(5)),
			message(frameMessage(1, frame(6))),
			model(current => expect(current.held).toEqual(Option.some(frame(6)))),
		)
	})

	it("drops a view that is older than or equal to the one held", () => {
		story(
			updateOnline,
			given(holding(6)),
			message(frameMessage(1, frame(5))),
			model(current => expect(current.held).toEqual(Option.some(frame(6)))),
			message(frameMessage(1, frame(6))),
			model(current => expect(current.held).toEqual(Option.some(frame(6)))),
		)
	})

	it("ignores frames from a socket epoch it no longer holds", () => {
		story(
			updateOnline,
			given(holding(5)),
			message(frameMessage(0, frame(9))),
			model(current => expect(current.held).toEqual(Option.some(frame(5)))),
		)
	})

	it("never shows a view for another seat, and stops until the player acts", () => {
		const after = run(holding(5), [frameMessage(1, frame(6, "B"))])

		expect(after.model.held).toEqual(Option.some(frame(5)))
		expect(after.model.connection).toEqual({ kind: "stopped", reason: "seat-mismatch" })
		expect(after.model.notice).toEqual(
			Option.some(
				"The room sent a view for seat B, but this browser holds seat A. It was not shown. Reload the room to start over.",
			),
		)

		// No automatic retry is scheduled, and Reconnect cannot change which seat the cookie maps to.
		expect(after.commands).toEqual([])
		expect(run(after.model, [Message.ClickedReconnect()]).model).toBe(after.model)

		const reload = run(after.model, [Message.ClickedReloadRoom()])
		expect(reload.commands).toEqual([{ name: "ReloadRoom", args: { href: `${origin}/r/${code}` } }])
	})

	it("learns its seat from the first view", () => {
		const fresh = {
			...initOnline({ origin, code: Option.some(code) }),
			connection: holding(1).connection,
		}

		expect(run(fresh, [frameMessage(1, frame(3, "C"))]).model.seat).toEqual(Option.some("C"))
	})
})

describe("online submits", () => {
	const roll = rollOf(frame(5))

	it("sends the attempt captured from the displayed view, once, with a reply timer", () => {
		const first = run(holding(5), [Message.AttemptedTurn({ attempt: roll })])

		expect(first.commands).toEqual([
			{ name: "SendFrame", args: { message: { kind: "submit", id: 1, attempt: roll } } },
			{ name: "AwaitReply", args: { id: 1 } },
		])
		expect(first.model.pending).toEqual(Option.some(1))

		const again = run(first.model, [Message.AttemptedTurn({ attempt: roll })])
		expect(again.commands).toEqual([])
		expect(again.model.placementError).toEqual(
			Option.some("Waiting for the room to answer your last action."),
		)
	})

	it("surfaces a rejection without changing the held view", () => {
		const after = run(holding(5), [
			Message.AttemptedTurn({ attempt: roll }),
			Message.ReceivedFrame({
				epoch: 1,
				message: {
					kind: "rejected",
					id: Option.some(1),
					reason: { kind: "turn", reason: { kind: "invalid-request" } },
				},
			}),
		])

		expect(after.model.held).toEqual(Option.some(frame(5)))
		expect(after.model.pending).toEqual(Option.none())
		expect(after.model.placementError).toEqual(
			Option.some("The room rejected that action: invalid-request. Choose a current action."),
		)
	})

	it("settles the pending action when a rejection carries no id", () => {
		const after = run(holding(5), [
			Message.AttemptedTurn({ attempt: roll }),
			Message.ReceivedFrame({
				epoch: 1,
				message: { kind: "rejected", id: Option.none(), reason: { kind: "malformed" } },
			}),
		])

		expect(after.model.pending).toEqual(Option.none())
		expect(after.model.placementError).toEqual(Option.some("The room could not read that message."))
		expect(after.model.connection).toEqual({ kind: "open", epoch: 1, attempt: 0 })
	})

	for (const order of ["view first", "accepted first"] as const)
		it(`settles a submit when its view and Accepted arrive ${order}`, () => {
			const view = frameMessage(1, frame(6))
			const accepted = Message.ReceivedFrame({ epoch: 1, message: { kind: "accepted", id: 1 } })

			const after = run(holding(5), [
				Message.AttemptedTurn({ attempt: roll }),
				...(order === "view first" ? [view, accepted] : [accepted, view]),
				// A late timer for an answered action changes nothing.
				Message.TimedOutReply({ id: 1 }),
			])

			expect(after.model.pending).toEqual(Option.none())
			expect(after.model.held).toEqual(Option.some(frame(6)))
			expect(after.model.connection).toEqual({ kind: "open", epoch: 1, attempt: 0 })
		})

	it("treats an unanswered action as a dropped socket and never resends it", () => {
		const timedOut = run(holding(5), [
			Message.AttemptedTurn({ attempt: roll }),
			Message.TimedOutReply({ id: 1 }),
		])

		expect(timedOut.model.pending).toEqual(Option.none())
		expect(timedOut.model.connection).toEqual({ kind: "waiting", epoch: 1, attempt: 1 })
		expect(timedOut.model.notice).toEqual(
			Option.some(
				"The room did not answer within 10 seconds. Reconnecting; your last action may not have applied.",
			),
		)

		const back = run(timedOut.model, [
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.OpenedSocket({ epoch: 2 }),
			frameMessage(2, frame(6)),
		])

		expect(names(back.commands)).toEqual(["ConfirmStable"])
		expect(back.model.held).toEqual(Option.some(frame(6)))
	})

	it("sends a fresh action after a drop while one was pending", () => {
		const after = run(holding(5), [
			Message.AttemptedTurn({ attempt: roll }),
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
		])

		expect(after.model.pending).toEqual(Option.none())
		expect(after.model.connection).toEqual({ kind: "waiting", epoch: 1, attempt: 1 })

		const resumed = run(after.model, [
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.OpenedSocket({ epoch: 2 }),
			frameMessage(2, frame(5)),
			Message.AttemptedTurn({ attempt: roll }),
		])

		expect(resumed.commands).toEqual([
			{ name: "ConfirmStable", args: { epoch: 2 } },
			{ name: "SendFrame", args: { message: { kind: "submit", id: 2, attempt: roll } } },
			{ name: "AwaitReply", args: { id: 2 } },
		])
	})

	it("words an encode failure apart from a lost connection", () => {
		const encode = run(holding(5), [
			Message.AttemptedTurn({ attempt: roll }),
			Message.FailedSend({ id: 1, reason: "encode" }),
		])

		expect(encode.model.placementError).toEqual(
			Option.some("This page could not encode that action, so it was not sent. Reload the page."),
		)

		const lost = run(holding(5), [
			Message.AttemptedTurn({ attempt: roll }),
			Message.FailedSend({ id: 1, reason: "not-connected" }),
		])

		expect(lost.model.placementError).toEqual(
			Option.some("Not connected to the room. Your action was not sent."),
		)
	})
})

describe("online connection", () => {
	it("claims once and keeps the control disabled until the reply", () => {
		const unseated: OnlineModel = {
			...holding(5),
			held: Option.none(),
			seat: Option.none(),
			connection: { kind: "idle" },
		}

		story(
			updateOnline,
			given(unseated),
			message(Message.ClickedJoin()),
			Command.expectExact(ClaimSeat({ origin, code, seat: "B" })),
			model(current => {
				expect(current.request).toEqual({ kind: "claiming" })
				expect(updateOnline(current, Message.ClickedJoin()).commands ?? []).toEqual([])
			}),
			Command.resolve(ClaimSeat, Message.ClaimedSeat({ seat: "C" })),
			model(current => {
				expect(current.request).toEqual({ kind: "none" })
				expect(current.seat).toEqual(Option.some("C"))
				expect(current.connection).toEqual({
					kind: "connecting",
					epoch: 2,
					attempt: 0,
					seated: true,
				})
			}),
		)
	})

	it("shows the join screen when a first connection has no seat, and refusals in words", () => {
		const idle = run(initOnline({ origin, code: Option.some(code) }), [
			Message.FailedSocket({ epoch: 1 }),
		])

		expect(idle.model.connection).toEqual({ kind: "idle" })

		for (const [reason, text] of [
			["started", "This game has started, so its seats are closed."],
			["network", "Could not reach the server. Check your connection and try again."],
			[
				"unexpected-response",
				"The server sent a reply this page cannot read. Reload the page and try again.",
			],
			[
				"ambiguous-seat",
				"This browser carries seat cookies for two seats in this room. Clear this site's cookies, then join again.",
			],
		] as const) {
			const refused = run(idle.model, [
				Message.ClickedJoin(),
				Message.RefusedClaim({ seat: "B", reason }),
			])

			expect(refused.model.request).toEqual({ kind: "none" })
			expect(refused.model.notice).toEqual(Option.some(text))
		}
	})

	it("keeps backoff growing until a socket has held open, then starts over", () => {
		const reopened = run(holding(5), [
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.OpenedSocket({ epoch: 2 }),
		])

		expect(reopened.model.connection).toEqual({ kind: "open", epoch: 2, attempt: 1 })

		// The server accepted, then closed at once: the next wait is longer.
		const flapped = run(reopened.model, [
			Message.ClosedSocket({ epoch: 2, code: 1006, reason: "" }),
		])

		expect(flapped.model.connection).toEqual({ kind: "waiting", epoch: 2, attempt: 2 })
		expect(flapped.commands).toEqual([{ name: "WaitToReconnect", args: { epoch: 2, attempt: 2 } }])

		const held = run(reopened.model, [
			Message.HeldConnection({ epoch: 2 }),
			Message.ClosedSocket({ epoch: 2, code: 1006, reason: "" }),
		])

		expect(held.model.connection).toEqual({ kind: "waiting", epoch: 2, attempt: 1 })
	})

	it("treats a failed socket on the open epoch as a drop and reconnects", () => {
		const after = run(holding(5), [Message.FailedSocket({ epoch: 1 })])
		expect(after.model.connection).toEqual({ kind: "waiting", epoch: 1, attempt: 1 })
	})

	it("offers to join again when the room forgets the seat, or connects keep failing", () => {
		const forgotten = run(holding(5), [
			Message.ClosedSocket({ epoch: 1, code: 1008, reason: "no seat" }),
		])

		expect(forgotten.model.connection).toEqual({ kind: "stopped", reason: "seat-unknown" })
		expect(offersJoin(forgotten.model)).toBe(true)

		const join = run(forgotten.model, [Message.ClickedJoin()])
		expect(join.model.request).toEqual({ kind: "claiming" })
		expect(names(join.commands)).toEqual(["ClaimSeat"])

		const failing = run(holding(5), [
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.FailedSocket({ epoch: 2 }),
			Message.ElapsedReconnectDelay({ epoch: 2 }),
			Message.FailedSocket({ epoch: 3 }),
		])

		expect(failing.model.connection).toEqual({ kind: "waiting", epoch: 3, attempt: 3 })
		expect(offersJoin(failing.model)).toBe(true)

		const rejoin = run(failing.model, [Message.ClickedJoin()])
		expect(rejoin.model.connection).toEqual({ kind: "stopped", reason: "seat-unknown" })
		expect(names(rejoin.commands)).toEqual(["ClaimSeat"])
	})

	it("keeps a way back when Join again fails while the server is down, and recovers when it returns", () => {
		// Seated mid-game, then three failed connects in a row: Join again is offered.
		const failing = run(holding(5), [
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.FailedSocket({ epoch: 2 }),
			Message.ElapsedReconnectDelay({ epoch: 2 }),
			Message.FailedSocket({ epoch: 3 }),
		]).model

		// The server is still down, so the claim fails too.
		const refused = run(failing, [
			Message.ClickedJoin(),
			Message.RefusedClaim({ seat: "B", reason: "network" }),
		]).model

		expect(refused.request).toEqual({ kind: "none" })
		expect(refused.connection).toEqual({ kind: "stopped", reason: "seat-unknown" })
		expect(offersJoin(refused)).toBe(true)
		expect(refused.notice).toEqual(
			Option.some("Could not reach the server. Check your connection and try again."),
		)

		// Reconnect works once the server is back.
		const reconnected = run(refused, [
			Message.ClickedReconnect(),
			Message.OpenedSocket({ epoch: 4 }),
			frameMessage(4, frame(6)),
		]).model

		expect(reconnected.connection).toEqual({ kind: "open", epoch: 4, attempt: 0 })
		expect(reconnected.held).toEqual(Option.some(frame(6)))

		// Join again also works once the server is back: the claim returns the held seat.
		const rejoined = run(refused, [
			Message.ClickedJoin(),
			Message.ClaimedSeat({ seat: "A" }),
			Message.OpenedSocket({ epoch: 4 }),
			frameMessage(4, frame(6)),
		]).model

		expect(rejoined.connection.kind).toBe("open")
		expect(rejoined.held).toEqual(Option.some(frame(6)))

		// While a claim is in flight Reconnect does nothing, so the two never race.
		const claiming = run(refused, [Message.ClickedJoin()]).model
		expect(run(claiming, [Message.ClickedReconnect()]).model).toBe(claiming)
	})

	it("shows an unavailable room and waits for the player to retry", () => {
		const after = run(holding(5), [
			Message.ClosedSocket({ epoch: 1, code: 1011, reason: "room-unavailable" }),
		])

		expect(after.model.connection).toEqual({ kind: "unavailable" })
		expect(after.model.notice).toEqual(
			Option.some("This room is unavailable right now. Try again later."),
		)
		expect(run(after.model, [Message.ClickedReconnect()]).model.connection.kind).toBe("connecting")
	})
})

describe("online log", () => {
	const base = (viewer: "A" | "B" | "C") => frameOf({ game: purchaseGame(), viewer, version: 1 })

	const withCounts = (
		view: PlayerView,
		phase: PlayerView["phase"],
		counts: { readonly A: number; readonly B: number; readonly C: number },
		ownHand: PlayerView["own"]["hand"],
	): PlayerView => ({
		...view,
		phase,
		own: { ...view.own, hand: ownHand },
		seats: Array.map(view.seats, seat => ({
			...seat,
			// The fixture seats only A to C; any other seat keeps its projected count.
			handCount:
				seat.id === "A"
					? counts.A
					: seat.id === "B"
						? counts.B
						: seat.id === "C"
							? counts.C
							: seat.handCount,
		})),
	})

	const playing = (frame: View, view: PlayerView) =>
		frame.view.kind === "playing" ? { ...frame.view, view } : frame.view

	const linesFor = (
		viewer: "A" | "B" | "C",
		before: {
			phase: PlayerView["phase"]
			counts: Record<"A" | "B" | "C", number>
			hand: PlayerView["own"]["hand"]
		},
		after: {
			phase: PlayerView["phase"]
			counts: Record<"A" | "B" | "C", number>
			hand: PlayerView["own"]["hand"]
		},
	) => {
		const frame = base(viewer)

		// The fixture is a playing view for every seat.
		if (frame.view.kind !== "playing") throw new Error("Expected play")
		const view = frame.view.view

		return describeChange({
			before: Option.some(
				playing(frame, withCounts(view, before.phase, before.counts, before.hand)),
			),
			after: playing(frame, withCounts(view, after.phase, after.counts, after.hand)),
		})
	}

	const cards = (lumber: number, wool: number, grain: number, brick: number, ore: number) => ({
		lumber,
		wool,
		grain,
		brick,
		ore,
	})

	const naming = (lines: ReadonlyArray<string>) =>
		Array.filter(Resource.literals, resource => Array.some(lines, Str.includes(resource)))

	it("names thief and victim, never the card, for the thief, the victim, and everyone else", () => {
		const timing = { kind: "after-roll", dice: [3, 4] } as const
		const choosing = { kind: "choosing-victim", seat: "A", timing, cause: "seven" } as const
		const actions = { kind: "actions", seat: "A", dice: [3, 4], offer: Option.none() } as const

		// Each viewer sees its own hand; the thief gains an ore, the victim loses it.
		const own = {
			A: [cards(1, 1, 1, 1, 1), cards(1, 1, 1, 1, 2)],
			B: [cards(0, 0, 0, 0, 2), cards(0, 0, 0, 0, 1)],
			C: [cards(3, 0, 0, 0, 0), cards(3, 0, 0, 0, 0)],
		} as const

		const lines = Array.map(["A", "B", "C"] as const, viewer =>
			linesFor(
				viewer,
				{ phase: choosing, counts: { A: 5, B: 2, C: 3 }, hand: own[viewer][0] },
				{ phase: actions, counts: { A: 6, B: 1, C: 3 }, hand: own[viewer][1] },
			),
		)

		for (const viewerLines of lines) {
			expect(viewerLines).toEqual(["Seat A stole 1 card from seat B."])
			expect(naming(viewerLines)).toEqual([])
		}
	})

	it("logs a discard as a public count, the same for the discarder and everyone else", () => {
		const queue = { actor: "B", remaining: ["C"] } as const
		const owed = { kind: "discarding", seat: "A", dice: [3, 4], queue, required: 5 } as const

		const next = {
			kind: "discarding",
			seat: "A",
			dice: [3, 4],
			queue: { actor: "C", remaining: [] },
			required: 4,
		} as const

		const own = {
			A: [cards(1, 1, 1, 1, 1), cards(1, 1, 1, 1, 1)],
			B: [cards(2, 2, 2, 2, 2), cards(1, 1, 1, 1, 1)],
			C: [cards(2, 2, 2, 2, 1), cards(2, 2, 2, 2, 1)],
		} as const

		const lines = Array.map(["A", "B", "C"] as const, viewer =>
			linesFor(
				viewer,
				{ phase: owed, counts: { A: 5, B: 10, C: 9 }, hand: own[viewer][0] },
				{ phase: next, counts: { A: 5, B: 5, C: 9 }, hand: own[viewer][1] },
			),
		)

		for (const viewerLines of lines) {
			expect(viewerLines).toEqual(["Seat B discarded 5 cards."])
			expect(naming(viewerLines)).toEqual([])
		}
	})
})
