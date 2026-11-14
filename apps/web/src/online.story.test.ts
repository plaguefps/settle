import { projectFor, startGame, type SeatId } from "@settle/game-engine"
import { RoomCode, type View } from "@settle/protocol"
import { Option, Record, Result } from "effect"
import {
	all,
	expect as expectScene,
	expectAll,
	given as givenScene,
	role,
	scene,
	selector,
} from "foldkit/scene"
import { Command, given, message, model, story } from "foldkit/story"
import { describe, expect, it } from "vite-plus/test"
import { initializeFixtureDeck } from "../../../packages/game-engine/src/deck-fixture"
import { completedSetup } from "../test/game-fixture"
import { onlineView } from "./lobby-view"
import { Message } from "./main"
import {
	ClaimSeat,
	FocusOnline,
	initOnline,
	SendFrame,
	updateOnline,
	WaitToReconnect,
	type OnlineModel,
} from "./online"

const code = RoomCode.make("abcdefghijklmnopqrstuvwxyz")

const origin = "http://localhost:5199"

// Abort the fixture if completed setup cannot start a game.
const game = initializeFixtureDeck(Result.getOrThrow(startGame({ setup: completedSetup(3) })))

const frame = (version: number, viewer: SeatId = "A"): View => ({
	kind: "view",
	version,
	view: { kind: "playing", viewer, board: game.board, view: projectFor({ game, viewer }) },
})

const connected: OnlineModel = {
	...initOnline({ origin, code: Option.some(code) }),
	connection: { kind: "open", epoch: 1, attempt: 0 },
}

const holding = (version: number): OnlineModel => ({
	...connected,
	held: Option.some(frame(version)),
})

const rollOf = (view: View) => {
	// The fixture opens on seat A's roll; any other turn invalidates it.
	if (view.view.kind !== "playing" || view.view.view.turn.kind !== "awaiting-roll")
		throw new Error("Expected seat A to roll")

	return view.view.view.turn.roll
}

describe("online room", () => {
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
			message(Message.ReceivedFrame({ epoch: 1, message: frame(6) })),
			model(current => expect(current.held).toEqual(Option.some(frame(6)))),
		)
	})

	it("drops a view that is older than or equal to the one held", () => {
		story(
			updateOnline,
			given(holding(6)),
			message(Message.ReceivedFrame({ epoch: 1, message: frame(5) })),
			model(current => expect(current.held).toEqual(Option.some(frame(6)))),
			message(Message.ReceivedFrame({ epoch: 1, message: frame(6, "B") })),
			model(current => expect(current.held).toEqual(Option.some(frame(6)))),
		)
	})

	it("ignores frames from a socket epoch it no longer holds", () => {
		story(
			updateOnline,
			given(holding(5)),
			message(Message.ReceivedFrame({ epoch: 0, message: frame(9) })),
			model(current => expect(current.held).toEqual(Option.some(frame(5)))),
		)
	})

	it("submits the attempt captured from the displayed view, once", () => {
		const roll = rollOf(frame(5))

		story(
			updateOnline,
			given(holding(5)),
			message(Message.AttemptedTurn({ attempt: roll })),
			Command.expectExact(SendFrame({ message: { kind: "submit", id: 1, attempt: roll } })),
			model(current => {
				expect(current.pending).toEqual(Option.some(1))

				// A second click before the reply sends nothing.
				const again = updateOnline(current, Message.AttemptedTurn({ attempt: roll }))
				expect(again.commands ?? []).toEqual([])
				expect(again.model.placementError).toEqual(
					Option.some("Waiting for the room to answer your last action."),
				)
			}),
			Command.resolve(SendFrame, Message.SentFrame({ id: 1 })),
		)
	})

	it("surfaces a rejection without changing the held view", () => {
		const roll = rollOf(frame(5))

		story(
			updateOnline,
			given(holding(5)),
			message(Message.AttemptedTurn({ attempt: roll })),
			Command.resolve(SendFrame, Message.SentFrame({ id: 1 })),
			message(
				Message.ReceivedFrame({
					epoch: 1,
					message: {
						kind: "rejected",
						id: Option.some(1),
						reason: { kind: "turn", reason: { kind: "invalid-request" } },
					},
				}),
			),
			model(current => {
				expect(current.held).toEqual(Option.some(frame(5)))
				expect(current.pending).toEqual(Option.none())
				expect(current.placementError).toEqual(
					Option.some("The room rejected that action: invalid-request. Choose a current action."),
				)
			}),
		)
	})

	for (const order of ["view first", "accepted first"] as const)
		it(`settles a submit when its view and Accepted arrive ${order}`, () => {
			const roll = rollOf(frame(5))
			const view = Message.ReceivedFrame({ epoch: 1, message: frame(6) })
			const accepted = Message.ReceivedFrame({ epoch: 1, message: { kind: "accepted", id: 1 } })

			story(
				updateOnline,
				given(holding(5)),
				message(Message.AttemptedTurn({ attempt: roll })),
				Command.resolve(SendFrame, Message.SentFrame({ id: 1 })),
				...(order === "view first"
					? [message(view), message(accepted)]
					: [
							message(accepted),
							Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
							message(view),
						]),
				...(order === "view first"
					? [Command.resolve(FocusOnline, Message.CompletedPlacementFocus())]
					: []),
				model(current => {
					expect(current.pending).toEqual(Option.none())
					expect(current.held).toEqual(Option.some(frame(6)))
				}),
			)
		})

	it("claims once and keeps the control disabled until the reply", () => {
		const unseated: OnlineModel = { ...connected, connection: { kind: "idle" } }

		story(
			updateOnline,
			given(unseated),
			message(Message.ClickedJoin()),
			Command.expectExact(ClaimSeat({ origin, code, seat: "B" })),
			model(current => {
				expect(current.request).toEqual({ kind: "claiming" })

				// A second click while the claim is in flight sends no second claim.
				const again = updateOnline(current, Message.ClickedJoin())
				expect(again.commands ?? []).toEqual([])
				expect(again.model).toBe(current)
			}),
			Command.resolve(ClaimSeat, Message.ClaimedSeat({ seat: "C" })),
			model(current => {
				expect(current.request).toEqual({ kind: "none" })
				expect(current.connection).toEqual({
					kind: "connecting",
					epoch: 2,
					attempt: 0,
					seated: true,
				})
			}),
		)
	})

	it("shows the join screen when a first connection has no seat, and a refusal as a notice", () => {
		story(
			updateOnline,
			given(initOnline({ origin, code: Option.some(code) })),
			message(Message.FailedSocket({ epoch: 1 })),
			model(current => expect(current.connection).toEqual({ kind: "idle" })),
			message(Message.ClickedJoin()),
			Command.resolve(ClaimSeat, Message.RefusedClaim({ seat: "B", reason: "started" })),
			model(current => {
				expect(current.request).toEqual({ kind: "none" })
				expect(current.notice).toEqual(
					Option.some("This game has started, so its seats are closed."),
				)
			}),
		)
	})

	it("reconnects with backoff after a drop and takes the next view", () => {
		story(
			updateOnline,
			given(holding(5)),
			message(Message.ClosedSocket({ epoch: 1, code: 1006, reason: "" })),
			model(current => {
				expect(current.connection).toEqual({ kind: "waiting", epoch: 1, attempt: 1 })
				expect(current.notice).toEqual(Option.some("Connection lost. Reconnecting."))
			}),
			Command.resolve(WaitToReconnect, Message.ElapsedReconnectDelay({ epoch: 1 })),
			model(current =>
				expect(current.connection).toEqual({
					kind: "connecting",
					epoch: 2,
					attempt: 1,
					seated: true,
				}),
			),
			message(Message.OpenedSocket({ epoch: 2 })),
			message(Message.ReceivedFrame({ epoch: 2, message: frame(7) })),
			model(current => {
				expect(current.connection).toEqual({ kind: "open", epoch: 2 })
				expect(current.held).toEqual(Option.some(frame(7)))
			}),
		)
	})

	it("treats a failed socket on the open epoch as a drop and reconnects", () => {
		story(
			updateOnline,
			given(holding(5)),
			message(Message.FailedSocket({ epoch: 1 })),
			model(current =>
				expect(current.connection).toEqual({ kind: "waiting", epoch: 1, attempt: 1 }),
			),
			Command.resolve(WaitToReconnect, Message.ElapsedReconnectDelay({ epoch: 1 })),
			model(current => expect(current.connection.kind).toBe("connecting")),
		)
	})

	it("shows an unavailable room and waits for the player to retry", () => {
		story(
			updateOnline,
			given(holding(5)),
			message(Message.ClosedSocket({ epoch: 1, code: 1011, reason: "room-unavailable" })),
			model(current => {
				expect(current.connection).toEqual({ kind: "unavailable" })
				expect(current.notice).toEqual(
					Option.some("This room is unavailable right now. Try again later."),
				)
			}),
			message(Message.ClickedReconnect()),
			model(current =>
				expect(current.connection).toEqual({
					kind: "connecting",
					epoch: 2,
					attempt: 0,
					seated: true,
				}),
			),
		)
	})
})

describe("online screen", () => {
	it("shows only the viewer's own hand and counts for every other seat", () => {
		const asB: OnlineModel = { ...connected, held: Option.some(frame(5, "B")) }

		scene(
			{ update: updateOnline, view: onlineView },
			givenScene(asB),
			expectScene(role("heading", { name: "Online turns" })).toExist(),
			expectAll(all.selector(".seat-summary dl")).toHaveCount(1),
			expectAll(all.selector(".seat-summary .hand-count")).toHaveCount(2),
			expectScene(selector('.seat-summary[aria-label^="Seat B"] dl')).toExist(),
			expectScene(selector("#roll")).not.toExist(),
			expectScene(selector("#seat-count")).not.toExist(),
		)
	})

	it("lets the active seat roll with the attempt its view holds", () => {
		scene(
			{ update: updateOnline, view: onlineView },
			givenScene(holding(5)),
			expectScene(selector("#roll")).toExist(),
		)
	})
})
