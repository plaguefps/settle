import { attemptTurn, projectFor, type PlayerView } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { roomPaths, type View } from "@settle/protocol"
import { Array, Effect, Option, Record, String as Str, type Scope } from "effect"
import { Story } from "effect/ui/testing"
import { describe, expect, it } from "vite-plus/test"
import { fold } from "../../test/fold"
import { purchaseGame } from "../../test/game-fixture"
import { code, frameOf, origin, rollGame, seatedWith } from "../../test/room-fixture"
import { AppNoDeps } from "./application"
import { Message } from "./message"
import {
	ClaimSeat,
	connectionRequest,
	describeChange,
	inactiveText,
	initApp,
	notConnectedText,
	notSentText,
	offersJoin,
	offersLeave,
	offersReconnect,
	probeAfter,
	refusedControl,
	removedText,
	type AppModel,
} from "./root"

const frame = (version: number, viewer: "A" | "B" | "C" = "A"): View =>
	frameOf({ game: rollGame, viewer, version })

const holding = (version: number): AppModel => seatedWith(frame(version))

const rollOf = (view: View) => {
	// The fixture opens on seat A's roll; any other turn invalidates it.
	if (view.view.kind !== "playing" || view.view.view.turn.kind !== "awaiting-roll")
		throw new Error("Expected seat A to roll")

	return view.view.view.turn.roll
}

/** Sends messages to the page in order, collecting each Command's name and args. */
const run = (start: AppModel, messages: ReadonlyArray<Message>) => {
	const { model, commands } = fold(start, messages)

	return { model, commands: Array.map(commands, ({ name, args }) => ({ name, args })) }
}

const names = (commands: ReadonlyArray<{ readonly name: string }>) =>
	Array.map(commands, command => command.name)

/** Whether a Command asks the room for a seat, by the player's claim or the tab's own probe. */
const claims = (name: string) => name === "rooms/ClaimSeat" || name === "rooms/ProbeSeat"

const frameMessage = (epoch: number, view: View) => Message.ReceivedFrame({ epoch, message: view })

type Steps = Story.Steps<typeof AppNoDeps>

/** A story of the page from `start`, run to its end check. */
const story = (start: AppModel, steps: (s: Steps) => void) =>
	(
		Effect.map(Story.make(AppNoDeps, { origin, code: Option.some(code) }), s =>
			steps(s.given(start)),
		) satisfies Effect.Effect<void, never, Scope.Scope>
	).pipe(Effect.scoped, Effect.runSync)

describe("views", () => {
	it("starts by connecting to an invite link and holds no game of its own", () => {
		const fresh = initApp({ origin, code: Option.some(code) })
		expect(fresh.connection).toEqual({ kind: "connecting", epoch: 1, attempt: 0, seated: false })
		expect(fresh.held).toEqual(Option.none())
		expect(Record.keys(fresh)).not.toContain("session")
	})

	it("logs the room's last action only for a view exactly one version newer than the held one", () => {
		const bought = (version: number): View => {
			const pushed = frame(version, "B")

			// The fixture is a playing view.
			if (pushed.view.kind !== "playing") throw new Error("Expected play")

			return {
				...pushed,
				view: {
					...pushed.view,
					action: Option.some({ seat: "A", kind: "buy-development", auto: false }),
				},
			}
		}

		for (const [version, log] of [
			[6, ["Seat A bought a development card."]],
			[7, []],
		] as const)
			story(seatedWith(frame(5, "B")), s => {
				s.send(frameMessage(1, bought(version)))
				expect(s.model.log).toEqual(log)
			})
	})

	it("replaces the held view with a pushed newer view", () => {
		story(holding(5), s => {
			s.send(frameMessage(1, frame(6)))
			expect(s.model.held).toEqual(Option.some(frame(6)))
		})
	})

	it("drops a view that is older than or equal to the one held", () => {
		story(holding(6), s => {
			s.send(frameMessage(1, frame(5)))
			expect(s.model.held).toEqual(Option.some(frame(6)))
			s.send(frameMessage(1, frame(6)))
			expect(s.model.held).toEqual(Option.some(frame(6)))
		})
	})

	it("ignores frames from a socket epoch it no longer holds", () => {
		story(holding(5), s => {
			s.send(frameMessage(0, frame(9)))
			expect(s.model.held).toEqual(Option.some(frame(5)))
		})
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
			...initApp({ origin, code: Option.some(code) }),
			connection: holding(1).connection,
		}

		expect(run(fresh, [frameMessage(1, frame(3, "C"))]).model.seat).toEqual(Option.some("C"))
	})
})

describe("submits", () => {
	const roll = rollOf(frame(5))

	it("sends the attempt captured from the displayed view, once, with a reply timer", () => {
		const first = run(holding(5), [Message.AttemptedTurn({ attempt: roll })])

		expect(first.commands).toEqual([
			{ name: "rooms/SendFrame", args: { message: { kind: "submit", id: 1, attempt: roll } } },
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

	it("keeps a shown rejection when a reconnect re-sends the view it already holds", () => {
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
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.OpenedSocket({ epoch: 2 }),
			// The upgrade's snapshot repeats the held version; adopting it again would reset the page.
			frameMessage(2, frame(5)),
		])

		expect(after.model.connection).toEqual({ kind: "open", epoch: 2, attempt: 1 })
		expect(after.model.held).toEqual(Option.some(frame(5)))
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
			{ name: "rooms/SendFrame", args: { message: { kind: "submit", id: 2, attempt: roll } } },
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

describe("connection", () => {
	it("claims once and keeps the control disabled until the reply", () => {
		const unseated: AppModel = {
			...holding(5),
			held: Option.none(),
			seat: Option.none(),
			connection: { kind: "idle" },
		}

		story(unseated, s => {
			s.send(Message.ClickedJoin()).expectExact(ClaimSeat.make({ origin, code, seat: "B" }))
			expect(s.model.requesting).toBe(true)
			expect(run(s.model, [Message.ClickedJoin()]).commands).toEqual([])
			s.resolve(ClaimSeat, Message.ClaimedSeat({ seat: "C" }))
			expect(s.model.requesting).toBe(false)
			expect(s.model.seat).toEqual(Option.some("C"))
			expect(s.model.connection).toEqual({
				kind: "connecting",
				epoch: 2,
				attempt: 0,
				seated: true,
			})
		})
	})

	it("shows the join screen when a first connection has no seat, and refusals in words", () => {
		const idle = run(initApp({ origin, code: Option.some(code) }), [
			Message.FailedSocket({ epoch: 1 }),
		])

		expect(idle.model.connection).toEqual({ kind: "idle" })

		for (const [reason, text] of [
			["started", "This game has no seat left to join."],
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
			const refused = run(idle.model, [Message.ClickedJoin(), Message.RefusedClaim({ reason })])

			expect(refused.model.requesting).toBe(false)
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
		expect(join.model.requesting).toBe(true)
		expect(names(join.commands)).toEqual(["rooms/ClaimSeat"])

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
		expect(names(rejoin.commands)).toEqual(["rooms/ClaimSeat"])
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
			Message.RefusedClaim({ reason: "network" }),
		]).model

		expect(refused.requesting).toBe(false)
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

describe("log", () => {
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
			action: Option.none(),
			absent: [],
			bots: [],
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

	it("names the seat that rolled when a view arrives over skipped ones, not the seat that was due", () => {
		const due = { kind: "awaiting-roll", seat: "B" } as const
		const rolled = { kind: "actions", seat: "C", dice: [2, 5], offer: Option.none() } as const
		const own = cards(1, 0, 0, 0, 0)
		const counts = { A: 4, B: 4, C: 4 }

		// Seat B's roll and turn were skipped; the tab next sees seat C after its roll.
		const skipped = linesFor(
			"A",
			{ phase: due, counts, hand: own },
			{ phase: rolled, counts, hand: own },
		)

		expect(skipped).toEqual(["Seat C rolled 2 + 5 = 7."])

		// The same seat's roll, seen as one step, is logged once and named the same way.
		const step = linesFor(
			"A",
			{ phase: { kind: "awaiting-roll", seat: "C" }, counts, hand: own },
			{ phase: rolled, counts, hand: own },
		)

		expect(step).toEqual(["Seat C rolled 2 + 5 = 7."])

		// Another seat's turn already after its roll, then seat C's: a gap that skipped C's roll view.
		const later = linesFor(
			"A",
			{
				phase: { kind: "actions", seat: "B", dice: [3, 3], offer: Option.none() },
				counts,
				hand: own,
			},
			{ phase: rolled, counts, hand: own },
		)

		expect(later).toEqual(["Seat C rolled 2 + 5 = 7."])

		// A move within seat C's turn logs no roll.
		const within = linesFor(
			"A",
			{ phase: rolled, counts, hand: own },
			{ phase: rolled, counts, hand: own },
		)

		expect(within).toEqual([])
	})

	it("logs a discard as a public count, the same for the discarder and everyone else", () => {
		const owed = { kind: "discarding", seat: "A", dice: [3, 4], owing: ["B", "C"] } as const
		const next = { kind: "discarding", seat: "A", dice: [3, 4], owing: ["C"] } as const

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

describe("refused sockets", () => {
	/** Seated and open, then the socket drops and `failures` reconnects fail before opening. */
	const failing = (failures: number, start: AppModel = holding(5)) =>
		run(start, [
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			...Array.flatMap(Array.range(1, failures), index => [
				Message.ElapsedReconnectDelay({ epoch: index }),
				Message.FailedSocket({ epoch: index + 1 }),
			]),
		])

	const probing = failing(probeAfter)

	it("asks the room once with a claim after three connects fail before opening", () => {
		expect(Array.filter(names(failing(probeAfter - 1).commands), claims)).toEqual([])

		expect(probing.model.requesting).toBe(true)
		expect(probing.model.connection).toEqual({ kind: "waiting", epoch: 4, attempt: 4 })
		expect(Array.takeRight(probing.commands, 1)).toEqual([
			{ name: "rooms/ProbeSeat", args: { origin, code, seat: "A" } },
		])
		expect(probing.model.notice).toEqual(
			Option.some("Could not connect (attempt 4). Checking this browser's seat with the room."),
		)

		// While the probe is in flight nothing else starts: no timer, no Reconnect, no Join again.
		expect(names(Array.takeRight(probing.commands, 1))).toEqual(["rooms/ProbeSeat"])
		expect(run(probing.model, [Message.ClickedReconnect()]).model).toBe(probing.model)
		expect(run(probing.model, [Message.ClickedJoin()]).model).toBe(probing.model)
		expect(run(probing.model, [Message.ElapsedReconnectDelay({ epoch: 4 })]).model).toBe(
			probing.model,
		)
	})

	it("does not probe for a browser that holds no seat", () => {
		const unseated = failing(probeAfter, { ...holding(5), seat: Option.none() })

		expect(Array.filter(names(unseated.commands), claims)).toEqual([])
		expect(unseated.model.requesting).toBe(false)
		expect(unseated.model.connection.kind).toBe("waiting")
	})

	it("never probes while a claim is already in flight", () => {
		const claiming = failing(probeAfter, { ...holding(5), requesting: true })

		expect(Array.filter(names(claiming.commands), claims)).toEqual([])
		expect(claiming.model.requesting).toBe(true)
	})

	for (const [refusal, control, text] of [
		[
			"ambiguous-seat",
			"join",
			"This browser carries seat cookies for two seats in this room. Clear this site's cookies, then join again.",
		],
		["no-room", "leave", "This room does not exist. Check the invite link."],
		["started", "leave", "This game has no seat left to join."],
		["seat-taken", "leave", "Every seat in this room is taken."],
		["forbidden-origin", "reload", "The room refused this page's origin."],
		[
			"no-seat",
			"reload",
			"This browser no longer holds a seat in this room. Reload the room to join again.",
		],
	] as const)
		it(`stops on a ${refusal} probe and offers ${control}`, () => {
			const after = run(probing.model, [Message.RefusedProbe({ reason: refusal })])

			expect(after.commands).toEqual([])
			expect(after.model.requesting).toBe(false)
			expect(after.model.connection).toEqual({ kind: "refused", refusal })
			expect(after.model.notice).toEqual(Option.some(text))
			expect(refusedControl(after.model.connection)).toEqual(Option.some(control))
			expect(offersJoin(after.model)).toBe(control === "join")
			expect(offersReconnect(after.model.connection)).toBe(control === "join")
		})

	it("shows an unavailable room when the probe says so", () => {
		const after = run(probing.model, [Message.RefusedProbe({ reason: "room-unavailable" })])

		expect(after.commands).toEqual([])
		expect(after.model.connection).toEqual({ kind: "unavailable" })
		expect(after.model.notice).toEqual(
			Option.some("This room is unavailable right now. Try again later."),
		)
	})

	for (const reason of ["network", "unexpected-response", "client-error"] as const)
		it(`keeps retrying when the probe fails with ${reason}, and probes again later`, () => {
			const after = run(probing.model, [Message.RefusedProbe({ reason })])

			expect(after.model.requesting).toBe(false)
			expect(after.model.connection).toEqual({ kind: "waiting", epoch: 4, attempt: 4 })
			expect(after.commands).toEqual([{ name: "WaitToReconnect", args: { epoch: 4, attempt: 4 } }])
			expect(after.model.notice).toEqual(
				Option.some(
					"Could not connect (attempt 4). The server may be down, or this browser's seat cookie is gone. Keep waiting, or join again to take a seat.",
				),
			)

			const again = run(
				after.model,
				Array.flatMap(Array.range(4, 3 + probeAfter), index => [
					Message.ElapsedReconnectDelay({ epoch: index }),
					Message.FailedSocket({ epoch: index + 1 }),
				]),
			)

			expect(names(again.commands)).toEqual([
				"WaitToReconnect",
				"WaitToReconnect",
				"rooms/ProbeSeat",
			])
		})

	it("keeps retrying when the probe returns the held seat, then stops after three more failures", () => {
		const confirmed = run(probing.model, [Message.ProbedSeat({ seat: "A" })])

		expect(confirmed.model.requesting).toBe(false)
		expect(confirmed.model.seat).toEqual(Option.some("A"))
		expect(confirmed.model.held).toEqual(holding(5).held)
		expect(confirmed.commands).toEqual([
			{ name: "WaitToReconnect", args: { epoch: 4, attempt: 4 } },
		])

		const twice = run(confirmed.model, [
			Message.ElapsedReconnectDelay({ epoch: 4 }),
			Message.FailedSocket({ epoch: 5 }),
			Message.ElapsedReconnectDelay({ epoch: 5 }),
			Message.FailedSocket({ epoch: 6 }),
		])

		expect(twice.model.connection.kind).toBe("waiting")

		const stopped = run(twice.model, [
			Message.ElapsedReconnectDelay({ epoch: 6 }),
			Message.FailedSocket({ epoch: 7 }),
		])

		expect(stopped.commands).toEqual([])
		expect(stopped.model.connection).toEqual({ kind: "stopped", reason: "socket-refused" })
		expect(stopped.model.notice).toEqual(
			Option.some(
				"The room refuses this browser's connection, although it still holds seat A for it. Reconnect to try again, or join again.",
			),
		)
		expect(offersJoin(stopped.model)).toBe(true)
		expect(offersReconnect(stopped.model.connection)).toBe(true)

		// Reconnect starts a fresh streak, which probes again before it stops.
		const retried = run(stopped.model, [Message.ClickedReconnect()])
		expect(retried.model.connection).toEqual({
			kind: "connecting",
			epoch: 8,
			attempt: 0,
			seated: true,
		})
		expect(retried.model.refusals).toEqual({ unopened: 0, confirmed: false })
	})

	it("adopts a different seat the probe returns, as Join again does, and says so", () => {
		const moved = run(probing.model, [Message.ProbedSeat({ seat: "C" })])

		expect(moved.model.seat).toEqual(Option.some("C"))
		expect(moved.model.held).toEqual(Option.none())
		expect(moved.model.connection).toEqual({
			kind: "connecting",
			epoch: 5,
			attempt: 0,
			seated: true,
		})

		const reseated = Option.some("This browser now holds seat C in this room.")

		expect(moved.model.notice).toEqual(reseated)

		// The explanation outlasts the socket opening and the first view for the new seat.
		const lobby: View = {
			kind: "view",
			clocks: [],
			absent: [],
			bots: [],
			overBots: [],
			version: 3,
			view: {
				kind: "lobby",
				viewer: "C",
				host: "A",
				board: frame(5).view.board,
				seats: [
					{ id: "A", claimed: true },
					{ id: "B", claimed: true },
					{ id: "C", claimed: true },
					{ id: "D", claimed: false },
				],
			},
		}

		const opened = run(moved.model, [Message.OpenedSocket({ epoch: 5 })])
		expect(opened.model.connection).toEqual({ kind: "open", epoch: 5, attempt: 0 })
		expect(opened.model.notice).toEqual(reseated)

		const viewed = run(opened.model, [frameMessage(5, lobby)])
		expect(viewed.model.held).toEqual(Option.some(lobby))
		expect(viewed.model.notice).toEqual(reseated)

		// A later notice for a real reason replaces it.
		const copied = run(viewed.model, [Message.CopiedInvite({ copied: true })])
		expect(copied.model.notice).toEqual(Option.some("Invite link copied."))
	})

	it("opens a first connection without a notice when none was showing", () => {
		const opened = run(initApp({ origin, code: Option.some(code) }), [
			Message.OpenedSocket({ epoch: 1 }),
		])

		expect(opened.model.notice).toEqual(Option.none())
	})

	it("starts the count over once a socket opens", () => {
		const opened = run(failing(probeAfter - 1).model, [
			Message.ElapsedReconnectDelay({ epoch: probeAfter }),
			Message.OpenedSocket({ epoch: probeAfter + 1 }),
		])

		expect(opened.model.refusals).toEqual({ unopened: 0, confirmed: false })
	})
})

describe("reload", () => {
	const game = purchaseGame()
	const view = projectFor({ game, viewer: "A" })

	// The fixture opens on seat A's actions with a road to build.
	const road = Option.getOrThrow(
		Array.findFirst(
			view.turn.kind === "actions" ? view.turn.builds : [],
			attempt => attempt.target.kind === "road",
		),
	)

	const built = attemptTurn({ game, attempt: road })

	// The fixture's offered road always builds.
	if (built.kind !== "accepted") throw new Error("Expected the road to build")

	it("adopts the first view after a reload without replaying its placements, then logs the next one", () => {
		const reloaded = run(initApp({ origin, code: Option.some(code) }), [
			Message.OpenedSocket({ epoch: 1 }),
			frameMessage(1, frameOf({ game, viewer: "A", version: 9 })),
		])

		expect(view.buildings.length + view.roads.length).toBeGreaterThan(0)
		expect(reloaded.model.log).toEqual(["Rejoined the room as seat A."])
		expect(Array.some(reloaded.model.log, Str.includes("placed"))).toBe(false)

		const next = run(reloaded.model, [
			frameMessage(1, frameOf({ game: built.game, viewer: "A", version: 10 })),
		])

		const added = next.model.log.slice(reloaded.model.log.length)
		expect(added).toHaveLength(1)
		expect(added[0]).toMatch(/^Seat A placed a road at /)
	})

	it("keeps the log to ten entries", () => {
		const full = { ...holding(5), log: Array.makeBy(10, index => `line ${index}`) }
		const after = run({ ...full, held: Option.none() }, [frameMessage(1, frame(6))])

		expect(after.model.log).toHaveLength(10)
		expect(Array.last(after.model.log)).toEqual(Option.some("Rejoined the room as seat A."))
	})

	it("still logs the claimed seats for a first view of the lobby", () => {
		const lobby: View = {
			kind: "view",
			clocks: [],
			absent: [],
			bots: [],
			overBots: [],
			version: 2,
			view: {
				kind: "lobby",
				viewer: "B",
				host: "A",
				board: game.board,
				seats: [
					{ id: "A", claimed: true },
					{ id: "B", claimed: true },
					{ id: "C", claimed: false },
					{ id: "D", claimed: false },
				],
			},
		}

		const after = run(initApp({ origin, code: Option.some(code) }), [
			Message.OpenedSocket({ epoch: 1 }),
			frameMessage(1, lobby),
		])

		expect(after.model.log).toEqual(["Seats claimed: A, B."])
	})
})

describe("connection notices", () => {
	const roll = rollOf(frame(5))

	for (const drop of [
		Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
		Message.FailedSocket({ epoch: 1 }),
	])
		it(`says an action awaiting its reply was abandoned when the socket drops (${drop._tag})`, () => {
			const dropped = run(holding(5), [Message.AttemptedTurn({ attempt: roll }), drop])

			expect(dropped.model.pending).toEqual(Option.none())
			expect(dropped.model.notice).toEqual(
				Option.some(
					"Connection lost. Reconnecting. Your last action got no reply and will not be resent; the board will show whether it applied.",
				),
			)

			// The send then fails on the closed socket: the room never saw it, and it is not resent.
			const failed = run(dropped.model, [Message.FailedSend({ id: 1, reason: "not-connected" })])

			expect(failed.model.placementError).toEqual(Option.some(notSentText))
			expect(failed.model.notice).toEqual(dropped.model.notice)
			expect(names([...dropped.commands, ...failed.commands])).toEqual([
				"rooms/SendFrame",
				"AwaitReply",
				"WaitToReconnect",
			])
		})

	it("keeps the plain drop notice when nothing was pending, and ignores an older action's late failure", () => {
		const dropped = run(holding(5), [Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" })])

		expect(dropped.model.notice).toEqual(Option.some("Connection lost. Reconnecting."))

		const late = { ...dropped.model, nextId: 3 }
		expect(run(late, [Message.FailedSend({ id: 1, reason: "not-connected" })]).model).toBe(late)
	})

	it("clears the not-connected hint once the socket opens again, and keeps other errors", () => {
		const offline = run(holding(5), [
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			Message.AttemptedTurn({ attempt: roll }),
		])

		expect(offline.model.placementError).toEqual(Option.some(notConnectedText))
		expect(names(offline.commands)).toEqual(["WaitToReconnect"])

		const back = run(offline.model, [
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.OpenedSocket({ epoch: 2 }),
		])

		expect(back.model.placementError).toEqual(Option.none())

		const unsent = run({ ...offline.model, placementError: Option.some(notSentText) }, [
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.OpenedSocket({ epoch: 2 }),
		])

		expect(unsent.model.placementError).toEqual(Option.some(notSentText))
	})
})

describe("cookie planted on the socket path", () => {
	/** Every upgrade fails before opening, from the open epoch `from` on, `count` times. */
	const refusedUpgrades = (from: number, count: number) =>
		Array.flatMap(Array.range(from, from + count - 1), epoch => [
			Message.ElapsedReconnectDelay({ epoch }),
			Message.FailedSocket({ epoch: epoch + 1 }),
		])

	it("stops with Reconnect and Join again when claims return the held seat but every upgrade is refused", () => {
		// Seat B's cookie rides only on the socket path, so each upgrade carries two seats (409)
		// while each claim carries only seat A's cookie and returns seat A.
		const first = run(holding(5), [
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			...refusedUpgrades(1, probeAfter),
			Message.ProbedSeat({ seat: "A" }),
			...refusedUpgrades(1 + probeAfter, probeAfter),
		])

		expect(first.model.connection).toEqual({ kind: "stopped", reason: "socket-refused" })
		expect(first.model.seat).toEqual(Option.some("A"))
		expect(first.model.held).toEqual(holding(5).held)
		expect(offersJoin(first.model)).toBe(true)
		expect(offersReconnect(first.model.connection)).toBe(true)
		expect(Array.filter(names(first.commands), claims)).toEqual(["rooms/ProbeSeat"])

		// Join again returns the same seat with no new cookie, and the same refusals stop it again.
		const again = run(first.model, [
			Message.ClickedJoin(),
			Message.ClaimedSeat({ seat: "A" }),
			Message.FailedSocket({ epoch: 2 + 2 * probeAfter }),
			...refusedUpgrades(2 + 2 * probeAfter, probeAfter - 1),
			Message.ProbedSeat({ seat: "A" }),
			...refusedUpgrades(1 + 3 * probeAfter, probeAfter),
		])

		expect(again.model.connection).toEqual({ kind: "stopped", reason: "socket-refused" })
		// Stopped means stopped: no timer is left to retry on its own.
		expect(
			run(again.model, [Message.ElapsedReconnectDelay({ epoch: 1 + 4 * probeAfter })]).model,
		).toBe(again.model)
		expect(Array.filter(names(again.commands), claims)).toEqual([
			"rooms/ClaimSeat",
			"rooms/ProbeSeat",
		])
	})
})

describe("seat removal", () => {
	const lobbyFrame = (viewer: "A" | "B" | "C", claimed: ReadonlyArray<string>): View => ({
		kind: "view",
		clocks: [],
		absent: [],
		bots: [],
		overBots: [],
		version: 4,
		view: {
			kind: "lobby",
			viewer,
			host: "A",
			board: frame(5).view.board,
			seats: Array.map(["A", "B", "C", "D"] as const, id => ({
				id,
				claimed: claimed.includes(id),
			})),
		},
	})

	const hostLobby = seatedWith(lobbyFrame("A", ["A", "B", "C"]))
	const guestLobby = seatedWith(lobbyFrame("B", ["A", "B", "C"]))

	it("sends the host's removal once, with a reply timer, and keeps controls busy until it settles", () => {
		const sent = run(hostLobby, [Message.ClickedRemove({ seat: "B" })])

		expect(sent.commands).toEqual([
			{ name: "rooms/SendFrame", args: { message: { kind: "remove", id: 1, seat: "B" } } },
			{ name: "AwaitReply", args: { id: 1 } },
		])
		expect(sent.model.pending).toEqual(Option.some(1))
		expect(run(sent.model, [Message.ClickedRemove({ seat: "C" })]).commands).toEqual([])

		const settledRemoval = run(sent.model, [
			frameMessage(1, { ...lobbyFrame("A", ["A", "C"]), version: 5 }),
			Message.ReceivedFrame({ epoch: 1, message: { kind: "accepted", id: 1 } }),
		])

		expect(settledRemoval.model.pending).toEqual(Option.none())
		expect(settledRemoval.model.log.at(-1)).toBe("Seats claimed: A, C.")
	})

	it("sends nothing for a guest, the host's own seat, an open seat, or while not connected", () => {
		for (const [label, model, seat] of [
			["a guest", guestLobby, "C"],
			["the host's own seat", hostLobby, "A"],
			["an open seat", hostLobby, "D"],
			["a pending action", { ...hostLobby, pending: Option.some(9) }, "B"],
			[
				"a dropped socket",
				{ ...hostLobby, connection: { kind: "waiting", epoch: 1, attempt: 1 } },
				"B",
			],
		] as const) {
			const after = run(model, [Message.ClickedRemove({ seat })])
			expect({ label, commands: after.commands }).toEqual({ label, commands: [] })
		}
	})

	it("sends the host's bot once, and logs the seats bots take and leave", () => {
		const alone = seatedWith(lobbyFrame("A", ["A"]))
		const sent = run(alone, [Message.ClickedAddBot()])

		expect(sent.commands).toEqual([
			{ name: "rooms/SendFrame", args: { message: { kind: "add-bot", id: 1 } } },
			{ name: "AwaitReply", args: { id: 1 } },
		])
		expect(run(sent.model, [Message.ClickedAddBot()]).commands).toEqual([])

		const added = run(sent.model, [
			frameMessage(1, { ...lobbyFrame("A", ["A", "B"]), version: 5, bots: ["B"] }),
			Message.ReceivedFrame({ epoch: 1, message: { kind: "accepted", id: 1 } }),
		])

		expect(added.model.log).toEqual(["A bot took seat B.", "Seats claimed: A, B."])

		// The host removes it like any other taken seat.
		const removed = run(added.model, [
			Message.ClickedRemove({ seat: "B" }),
			frameMessage(1, { ...lobbyFrame("A", ["A"]), version: 6 }),
		])

		expect(removed.commands[0]).toEqual({
			name: "rooms/SendFrame",
			args: { message: { kind: "remove", id: 2, seat: "B" } },
		})
		expect(removed.model.log.slice(2)).toEqual(["The bot left seat B.", "Seats claimed: A."])
	})

	it("logs a full lobby's bot giving its seat to a player, and taking it back, as one seat all along", () => {
		const all = ["A", "B", "C", "D"]

		const full = (version: number, seating: Partial<View>) =>
			frameMessage(1, { ...lobbyFrame("A", all), version, ...seating })

		const { model } = run(seatedWith({ ...lobbyFrame("A", all), bots: ["C", "D"] }), [
			full(5, { bots: ["D"], overBots: ["C"] }),
			full(6, { bots: ["C", "D"] }),
		])

		expect(model.log).toEqual([
			"A player took over seat C from its bot.",
			"The bot took seat C back.",
		])
	})

	it("adds no bot for a guest, in a full room, once the game starts, or while not connected", () => {
		for (const [label, model] of [
			["a guest", guestLobby],
			["a full room", seatedWith(lobbyFrame("A", ["A", "B", "C", "D"]))],
			["a started game", holding(5)],
			["a pending action", { ...hostLobby, pending: Option.some(9) }],
			["a dropped socket", { ...hostLobby, connection: { kind: "waiting", epoch: 1, attempt: 1 } }],
		] as const)
			expect({ label, commands: run(model, [Message.ClickedAddBot()]).commands }).toEqual({
				label,
				commands: [],
			})
	})

	it("says the room is full when a player took the last seat before the bot", () => {
		const refused = run(hostLobby, [
			Message.ClickedAddBot(),
			Message.ReceivedFrame({
				epoch: 1,
				message: { kind: "rejected", id: Option.some(1), reason: { kind: "full" } },
			}),
		])

		expect(refused.model.pending).toEqual(Option.none())
		expect(refused.model.placementError).toEqual(
			Option.some("Every seat in this room is taken, so no bot can join."),
		)
	})

	it("stops a removed tab with the host's message and no way forward but a new room", () => {
		const removed = run(guestLobby, [
			Message.ClosedSocket({ epoch: 1, code: 4001, reason: "removed" }),
		])

		expect(removed.commands).toEqual([])
		expect(removed.model.connection).toEqual({ kind: "stopped", reason: "removed" })
		expect(removed.model.notice).toEqual(Option.some(removedText))
		expect(removed.model.seat).toEqual(Option.none())
		expect(removed.model.held).toEqual(Option.none())
		expect(offersJoin(removed.model)).toBe(false)
		expect(offersReconnect(removed.model.connection)).toBe(false)
		expect(offersLeave(removed.model.connection)).toBe(true)

		// Nothing the player clicks, and no stale timer or socket event, reconnects or claims.
		const later = run(removed.model, [
			Message.ClickedReconnect(),
			Message.ClickedJoin(),
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.FailedSocket({ epoch: 1 }),
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
		])

		expect(later.commands).toEqual([])
		expect(later.model).toEqual(removed.model)
	})

	it("says a pending action was not applied when the removal closes the socket, and never resends it", () => {
		// A guest's only lobby action is refused by the room, so the one in flight is set directly.
		const inFlight: AppModel = { ...guestLobby, nextId: 4, pending: Option.some(3) }

		const closed = run(inFlight, [
			Message.ClosedSocket({ epoch: 1, code: 4001, reason: "removed" }),
			Message.FailedSend({ id: 3, reason: "not-connected" }),
			Message.TimedOutReply({ id: 3 }),
		])

		expect(closed.model.notice).toEqual(
			Option.some(`${removedText} Your last action was not applied.`),
		)
		expect(closed.model.pending).toEqual(Option.none())
		expect(names(closed.commands)).not.toContain("rooms/SendFrame")
		expect(closed.model.connection).toEqual({ kind: "stopped", reason: "removed" })
	})

	it("never claims from the lobby when connects keep failing, so a player removed while offline is not re-seated", () => {
		// The socket dropped before the host removed seat B, so the 4001 close never arrived. Every
		// reconnect is now refused, and a claim would quietly take a fresh seat in the lobby.
		const offline = run(guestLobby, [
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			...Array.flatMap(Array.range(1, 2 * probeAfter), epoch => [
				Message.ElapsedReconnectDelay({ epoch }),
				Message.FailedSocket({ epoch: epoch + 1 }),
			]),
		])

		expect(Array.filter(names(offline.commands), claims)).toEqual([])
		expect(offline.model.requesting).toBe(false)
		expect(offline.model.connection.kind).toBe("waiting")
		expect(offline.model.seat).toEqual(Option.some("B"))
		// Joining stays the player's own choice.
		expect(offersJoin(offline.model)).toBe(true)
	})

	it("keeps the removal notice when a copy finishes afterwards", () => {
		const removed = run(guestLobby, [
			Message.ClosedSocket({ epoch: 1, code: 4001, reason: "removed" }),
			Message.CopiedInvite({ copied: true }),
			Message.CopiedInvite({ copied: false }),
		])

		expect(removed.model.notice).toEqual(Option.some(removedText))
	})

	it("shows the join screen on a fresh load without claiming a seat", () => {
		const reloaded = run(initApp({ origin, code: Option.some(code) }), [
			Message.FailedSocket({ epoch: 1 }),
		])

		expect(reloaded.model.connection).toEqual({ kind: "idle" })
		expect(reloaded.commands).toEqual([])
		expect(reloaded.model.requesting).toBe(false)
	})
})

describe("a bot's seat in a running game", () => {
	/** Seat A bought a card, and nothing has happened since. */
	const bought = (viewer: "A" | "B" | "C", seating: Partial<View> = {}): View => {
		const held = frame(5, viewer)

		// The fixture is a playing view.
		if (held.view.kind !== "playing") throw new Error("Expected play")

		return {
			...held,
			bots: ["B", "C"],
			...seating,
			view: {
				...held.view,
				action: Option.some({ seat: "A", kind: "buy-development", auto: false }),
			},
		}
	}

	const joined = { bots: ["C"], overBots: ["B"] } as const

	it("reads once when a player takes it and when the bot takes it back, and replays no action", () => {
		for (const viewer of ["A", "C"] as const) {
			const start = seatedWith(bought(viewer))
			const taken = run(start, [frameMessage(1, bought(viewer, joined))])

			expect(taken.model.log).toEqual(["A player took over seat B from its bot."])
			expect(Option.map(taken.model.held, ({ bots, overBots }) => ({ bots, overBots }))).toEqual(
				Option.some(joined),
			)

			// The same frame again, as a reconnect sends it, says nothing new.
			expect(run(taken.model, [frameMessage(1, bought(viewer, joined))]).model).toBe(taken.model)

			const back = run(taken.model, [frameMessage(1, bought(viewer))])

			expect(back.model.log.slice(1)).toEqual(["The bot took seat B back."])
			expect(back.model.held).toEqual(start.held)
		}
	})

	it("says the bot took it back, not that its player returned, when that player was away", () => {
		const { model } = run(seatedWith(bought("A", { ...joined, absent: ["B"] })), [
			frameMessage(1, bought("A")),
		])

		expect(model.log).toEqual(["The bot took seat B back."])
	})

	it("is removed by the host alone, and only while a player has it and the game runs", () => {
		const host = seatedWith(bought("A", joined))

		expect(run(host, [Message.ClickedRemove({ seat: "B" })]).commands).toEqual([
			{ name: "rooms/SendFrame", args: { message: { kind: "remove", id: 1, seat: "B" } } },
			{ name: "AwaitReply", args: { id: 1 } },
		])

		for (const [label, model, seat] of [
			["a bot", host, "C"],
			["the host", host, "A"],
			["a player who took no bot's seat", seatedWith(bought("A", { bots: ["C"] })), "B"],
			["a guest asking", seatedWith(bought("C", { bots: [], overBots: ["B"] })), "B"],
			["a pending action", { ...host, pending: Option.some(9) }, "B"],
		] as const)
			expect({ label, commands: run(model, [Message.ClickedRemove({ seat })]).commands }).toEqual({
				label,
				commands: [],
			})
	})

	it("is never taken by a probe: a player removed while offline is told, and nothing is claimed", () => {
		const offline = run(seatedWith(bought("B", joined)), [
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			...Array.flatMap(Array.range(1, probeAfter), epoch => [
				Message.ElapsedReconnectDelay({ epoch }),
				Message.FailedSocket({ epoch: epoch + 1 }),
			]),
			Message.RefusedProbe({ reason: "no-seat" }),
			Message.ElapsedClaimDelay(),
		])

		expect(Array.filter(names(offline.commands), claims)).toEqual(["rooms/ProbeSeat"])
		expect(offline.model.connection).toEqual({ kind: "refused", refusal: "no-seat" })
		expect(refusedControl(offline.model.connection)).toEqual(Option.some("reload"))
	})
})

describe("inactivity", () => {
	const ticking: View = {
		...frame(5),
		clocks: [
			{
				decision: "turn",
				seats: ["A"],
				timer: { kind: "running", deadline: 1_000_060_000, left: 60_000 },
			},
		],
	}

	const inactive = Message.ClosedSocket({ epoch: 1, code: 4002, reason: "inactive" })

	it("stops on the inactivity close with its message and Join again, and never reconnects on its own", () => {
		const closed = run(seatedWith(ticking), [inactive])

		expect(closed.commands).toEqual([])
		expect(closed.model.connection).toEqual({ kind: "stopped", reason: "inactive" })
		expect(closed.model.notice).toEqual(Option.some(inactiveText))
		expect(offersJoin(closed.model)).toBe(true)
		expect(offersReconnect(closed.model.connection)).toBe(false)
		expect(offersLeave(closed.model.connection)).toBe(false)

		// The board stays on screen; its clocks no longer apply.
		expect(closed.model.seat).toEqual(Option.some("A"))
		expect(Option.map(closed.model.held, held => held.version)).toEqual(Option.some(5))
		expect(Option.map(closed.model.held, held => held.clocks)).toEqual(Option.some([]))

		// No stale timer or socket event reconnects, probes, or claims.
		const later = run(closed.model, [
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.FailedSocket({ epoch: 1 }),
			Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
			Message.HeldConnection({ epoch: 1 }),
			Message.ClickedReconnect(),
		])

		expect(later.commands).toEqual([])
		expect(later.model).toEqual(closed.model)
	})

	it("says a pending action was not applied when the inactivity close arrives, and never resends it", () => {
		const closed = run(holding(5), [
			Message.AttemptedTurn({ attempt: rollOf(frame(5)) }),
			inactive,
			Message.FailedSend({ id: 1, reason: "not-connected" }),
			Message.TimedOutReply({ id: 1 }),
		])

		expect(closed.model.notice).toEqual(
			Option.some(`${inactiveText} Your last action was not applied.`),
		)
		expect(closed.model.pending).toEqual(Option.none())
		expect(names(closed.commands)).toEqual(["rooms/SendFrame", "AwaitReply"])
		expect(closed.model.connection).toEqual({ kind: "stopped", reason: "inactive" })
	})

	it("joins again with the seat cookie it holds: a fresh socket, no claim, and the room's view adopted", () => {
		const closed = run(seatedWith(ticking), [inactive]).model
		const join = run(closed, [Message.ClickedJoin()])

		expect(join.commands).toEqual([])
		expect(join.model.connection).toEqual({
			kind: "connecting",
			epoch: 2,
			attempt: 0,
			seated: true,
		})
		expect(join.model.notice).toEqual(Option.none())

		// The room answers on the new socket; the same version takes the room's clocks back.
		const back = run(join.model, [Message.OpenedSocket({ epoch: 2 }), frameMessage(2, ticking)])

		expect(back.model.connection).toEqual({ kind: "open", epoch: 2, attempt: 0 })
		expect(back.model.held).toEqual(Option.some(ticking))
		expect(names(back.commands)).toEqual(["ConfirmStable"])
	})

	it("still reconnects on its own with backoff after an ordinary drop", () => {
		const dropped = run(holding(5), [Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" })])

		expect(dropped.model.connection).toEqual({ kind: "waiting", epoch: 1, attempt: 1 })
		expect(dropped.commands).toEqual([{ name: "WaitToReconnect", args: { epoch: 1, attempt: 1 } }])

		const retried = run(dropped.model, [
			Message.ElapsedReconnectDelay({ epoch: 1 }),
			Message.FailedSocket({ epoch: 2 }),
		])

		expect(retried.model.connection).toEqual({ kind: "waiting", epoch: 2, attempt: 2 })
		expect(retried.commands).toEqual([{ name: "WaitToReconnect", args: { epoch: 2, attempt: 2 } }])
	})

	it("logs a seat going away and joining again, even from views of the same version", () => {
		const away: View = { ...frame(5), absent: ["B"] }

		const logged = run(holding(5), [
			frameMessage(1, away),
			frameMessage(1, { ...frame(6), absent: ["B"] }),
			frameMessage(1, frame(6)),
		])

		expect(logged.model.log).toEqual([
			"Seat B ran out of time and is away. A bot plays it until it joins again.",
			"Seat B joined again.",
		])
	})

	describe("join marker", () => {
		const plain = `ws://localhost:5199${roomPaths.socket(code)}`
		const marked = `ws://localhost:5199${roomPaths.join(code)}`
		const url = (model: AppModel) => Option.map(connectionRequest(model), ({ url }) => url)

		it("is sent by the first socket after a page load, and kept while that socket opens", () => {
			const loaded = initApp({ origin, code: Option.some(code) })

			expect(url(loaded)).toEqual(Option.some(marked))
			expect(url(run(loaded, [Message.OpenedSocket({ epoch: 1 })]).model)).toEqual(
				Option.some(marked),
			)
		})

		it("is never sent by a reconnect the tab makes on its own, so the room's inactivity close stops it", () => {
			const dropped = run(holding(5), [
				Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
				Message.ElapsedReconnectDelay({ epoch: 1 }),
			])

			expect(dropped.model.connection).toEqual({
				kind: "connecting",
				epoch: 2,
				attempt: 1,
				seated: true,
			})
			expect(url(dropped.model)).toEqual(Option.some(plain))

			// Reconnect now is not a join either.
			const now = run(holding(5), [
				Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
				Message.ClickedReconnect(),
			])

			expect(url(now.model)).toEqual(Option.some(plain))

			// The room closes that socket for inactivity: the tab stops and waits for Join again.
			const stopped = run(dropped.model, [
				Message.OpenedSocket({ epoch: 2 }),
				Message.ClosedSocket({ epoch: 2, code: 4002, reason: "inactive" }),
			])

			expect(stopped.model.connection).toEqual({ kind: "stopped", reason: "inactive" })
			expect(names(stopped.commands)).toEqual(["ConfirmStable"])
			expect(connectionRequest(stopped.model)).toEqual(Option.none())
		})

		it("is sent by Join again, after an inactivity close or a claim the player asked for, until a socket opens", () => {
			const closed = run(seatedWith(frame(5)), [
				Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" }),
				Message.ElapsedReconnectDelay({ epoch: 1 }),
				Message.OpenedSocket({ epoch: 2 }),
				Message.ClosedSocket({ epoch: 2, code: 4002, reason: "inactive" }),
			]).model

			const joined = run(closed, [Message.ClickedJoin()]).model

			expect(joined.connection).toMatchObject({ kind: "connecting", epoch: 3 })
			expect(url(joined)).toEqual(Option.some(marked))
			expect(url(run(joined, [Message.OpenedSocket({ epoch: 3 })]).model)).toEqual(
				Option.some(marked),
			)

			// A dial that fails leaves the join unanswered, so every retry is still that join.
			const retried = run(joined, [
				Message.FailedSocket({ epoch: 3 }),
				Message.ElapsedReconnectDelay({ epoch: 3 }),
			]).model

			expect(retried.connection).toMatchObject({ kind: "connecting", epoch: 4 })
			expect(url(retried)).toEqual(Option.some(marked))

			const probing = run(retried, [
				Message.FailedSocket({ epoch: 4 }),
				Message.ElapsedReconnectDelay({ epoch: 4 }),
				Message.FailedSocket({ epoch: 5 }),
			])

			expect(names(probing.commands)).toEqual(["WaitToReconnect", "rooms/ProbeSeat"])

			const probed = run(probing.model, [
				Message.ProbedSeat({ seat: "A" }),
				Message.ElapsedReconnectDelay({ epoch: 5 }),
			]).model

			expect(probed.connection).toMatchObject({ kind: "connecting", epoch: 6 })
			expect(url(probed)).toEqual(Option.some(marked))

			const pressed = run(probed, [
				Message.FailedSocket({ epoch: 6 }),
				Message.ClickedReconnect(),
			]).model

			expect(pressed.connection).toMatchObject({ kind: "connecting", epoch: 7 })
			expect(url(pressed)).toEqual(Option.some(marked))

			// Its URL keys the socket, so it keeps the marker while open.
			const opened = run(pressed, [Message.OpenedSocket({ epoch: 7 })]).model

			expect(url(opened)).toEqual(Option.some(marked))

			// A later drop of that socket reconnects without it, however often the dial fails.
			const again = run(opened, [
				Message.ClosedSocket({ epoch: 7, code: 1006, reason: "" }),
				Message.ElapsedReconnectDelay({ epoch: 7 }),
			]).model

			expect(url(again)).toEqual(Option.some(plain))

			const reconnected = run(again, [
				Message.FailedSocket({ epoch: 8 }),
				Message.ClickedReconnect(),
			]).model

			expect(reconnected.connection).toMatchObject({ kind: "connecting", epoch: 9 })
			expect(url(reconnected)).toEqual(Option.some(plain))

			const reprobed = run(reconnected, [
				Message.FailedSocket({ epoch: 9 }),
				Message.ElapsedReconnectDelay({ epoch: 9 }),
				Message.FailedSocket({ epoch: 10 }),
				Message.ElapsedReconnectDelay({ epoch: 10 }),
				Message.FailedSocket({ epoch: 11 }),
				Message.ProbedSeat({ seat: "A" }),
				Message.ElapsedReconnectDelay({ epoch: 11 }),
			]).model

			expect(reprobed.connection).toMatchObject({ kind: "connecting", epoch: 12 })
			expect(url(reprobed)).toEqual(Option.some(plain))

			// The socket a claim opens after the player pressed Join carries it too.
			const unknown = run(holding(5), [Message.ClosedSocket({ epoch: 1, code: 1008, reason: "" })])

			const claimed = run(unknown.model, [
				Message.ClickedJoin(),
				Message.ClaimedSeat({ seat: "A" }),
			])

			expect(unknown.model.connection).toEqual({ kind: "stopped", reason: "seat-unknown" })
			expect(names(claimed.commands)).toEqual(["rooms/ClaimSeat"])
			expect(claimed.model.connection).toMatchObject({ kind: "connecting", epoch: 2 })
			expect(url(claimed.model)).toEqual(Option.some(marked))
		})
	})

	it("explains a refusal for an absent seat", () => {
		const refused = run(holding(5), [
			Message.AttemptedTurn({ attempt: rollOf(frame(5)) }),
			frameMessage(1, frame(5)),
			Message.ReceivedFrame({
				epoch: 1,
				message: { kind: "rejected", id: Option.some(1), reason: { kind: "absent" } },
			}),
		])

		expect(refused.model.placementError).toEqual(
			Option.some("Your turn ran out of time, so you are away. Join again to take your seat back."),
		)
	})
})
