import {
	actingSeat,
	attemptTurn,
	projectFor,
	type Game,
	type PlayDevelopmentAttempt,
	type SeatId,
} from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option } from "effect"
import {
	all,
	click,
	Command,
	expect,
	expectAll,
	given,
	role,
	scene,
	selector,
	text,
	type SceneStep,
} from "foldkit/scene"
import { expect as assert, describe, it } from "vite-plus/test"
import { developmentGame } from "../test/development-fixture"
import { purchaseGame } from "../test/game-fixture"
import {
	code,
	discardGame,
	frameOf,
	offerGame,
	origin,
	robberGame,
	rollGame,
	seatedWith,
	victimGame,
} from "../test/online-fixture"
import { developmentAttempts } from "./development-view"
import { onlineView } from "./lobby-view"
import { init, update } from "./main"
import { Message } from "./message"
import { FocusOnline, initOnline, removedText, updateOnline, type OnlineModel } from "./online"
import { view } from "./view"

const seats = ["A", "B", "C"] as const satisfies ReadonlyArray<SeatId>

const at = (game: Game, viewer: SeatId) => seatedWith(frameOf({ game, viewer, version: 7 }))

const run = (model: OnlineModel, ...steps: ReadonlyArray<SceneStep<OnlineModel, Message, never>>) =>
	scene({ update: updateOnline, view: onlineView }, given(model), ...steps)

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

describe("online lobby", () => {
	it("shows a refused start where the host can read it", () => {
		const lobby: OnlineModel = {
			...initOnline({ origin, code: Option.some(code) }),
			connection: { kind: "open", epoch: 1, attempt: 0 },
			seat: Option.some("A"),
			held: Option.some({
				kind: "view",
				version: 3,
				view: {
					kind: "lobby",
					viewer: "A",
					host: "A",
					board,
					seats: [
						{ id: "A", claimed: true },
						{ id: "B", claimed: true },
						{ id: "C", claimed: true },
						{ id: "D", claimed: false },
					],
				},
			}),
			placementError: Option.some(
				"The game needs seats A to C or A to D claimed before it can start.",
			),
		}

		run(
			lobby,
			expect(role("heading", { name: "Room lobby" })).toExist(),
			expect(selector("#lobby-error")).toHaveText(
				"The game needs seats A to C or A to D claimed before it can start.",
			),
			expect(selector("#start-game")).toHaveText("Start game with 3 seats"),
		)
	})

	it("offers Reconnect and Join again when the room forgets the seat", () => {
		const forgotten: OnlineModel = {
			...at(rollGame, "B"),
			connection: { kind: "stopped", reason: "seat-unknown" },
		}

		run(
			forgotten,
			expect(selector("#reconnect")).toExist(),
			expect(selector("#rejoin-room")).toHaveText("Join again"),
			expect(selector("#online-status .connection")).toHaveText("Disconnected from the room."),
		)
	})
})

describe("online seat removal", () => {
	const lobbyAs = (viewer: SeatId, claimed: ReadonlyArray<SeatId>): OnlineModel => ({
		...initOnline({ origin, code: Option.some(code) }),
		connection: { kind: "open", epoch: 1, attempt: 0 },
		seat: Option.some(viewer),
		held: Option.some({
			kind: "view",
			version: 3,
			view: {
				kind: "lobby",
				viewer,
				host: "A",
				board,
				seats: Array.map(["A", "B", "C", "D"] as const, id => ({
					id,
					claimed: claimed.includes(id),
				})),
			},
		}),
	})

	it("gives the host a Remove control beside every other taken seat", () => {
		run(
			lobbyAs("A", ["A", "B", "C"]),
			expect(role("button", { name: "Remove seat B" })).toBeEnabled(),
			expect(role("button", { name: "Remove seat C" })).toBeEnabled(),
			expect(selector("#remove-seat-A")).not.toExist(),
			expect(selector("#remove-seat-D")).not.toExist(),
			expectAll(all.selector(".remove-seat")).toHaveCount(2),
		)
	})

	for (const [label, model] of [
		["an action awaits the room", { ...lobbyAs("A", ["A", "B", "C"]), pending: Option.some(2) }],
		[
			"the socket is reconnecting",
			{
				...lobbyAs("A", ["A", "B", "C"]),
				connection: { kind: "waiting", epoch: 1, attempt: 1 },
			},
		],
	] as const)
		it(`disables Remove, like Start, while ${label}`, () => {
			run(
				model,
				expect(role("button", { name: "Remove seat B" })).toBeDisabled(),
				expect(selector("#start-game")).toBeDisabled(),
			)
		})

	it("shows guests no Remove control", () => {
		run(lobbyAs("B", ["A", "B", "C"]), expectAll(all.selector(".remove-seat")).toHaveCount(0))
	})

	for (const [claimed, open] of [
		[["A", "C", "D"], "B"],
		[["A", "C"], "B"],
		[["A", "B", "D"], "C"],
	] as const)
		it(`names the open seat a removal left between taken seats (${Array.join(claimed, ", ")})`, () => {
			run(
				lobbyAs("A", claimed),
				expect(selector("#start-game")).toBeDisabled(),
				expect(
					text(
						`Seat ${open} is open; the next player to join takes it. A game needs seats A to C or A to D taken.`,
					),
				).toExist(),
			)
		})

	it("keeps the plain player-count hint when no seat is skipped", () => {
		run(
			lobbyAs("A", ["A", "B"]),
			expect(text("A game needs three or four players. Share the invite link below.")).toExist(),
		)
	})

	it("tells a removed player why, with only the way back to the online page", () => {
		run(
			{
				...lobbyAs("B", ["A", "B", "C"]),
				seat: Option.none(),
				held: Option.none(),
				connection: { kind: "stopped", reason: "removed" },
				notice: Option.some(removedText),
			},
			expect(selector("#online-status .connection")).toHaveText("Removed from the room."),
			expect(selector("#online-status .notice")).toHaveText("The host removed you from the room."),
			expect(selector("#back-online")).toHaveAttr("href", "/online"),
			expect(selector("#rejoin-room")).not.toExist(),
			expect(selector("#reconnect")).not.toExist(),
			expect(selector("#join-room")).not.toExist(),
			expect(selector("#reload-room")).not.toExist(),
			expect(selector("#copy-invite")).not.toExist(),
			expectAll(all.selector("button")).toHaveCount(0),
			expect(
				text(
					"You are no longer in this room. To play again, open the invite link the host sends you.",
				),
			).toExist(),
		)
	})
})

describe("online dead ends", () => {
	it("shows Reconnect and Join again after a failed rejoin while the server is down", () => {
		const refused: OnlineModel = {
			...at(rollGame, "A"),
			connection: { kind: "stopped", reason: "seat-unknown" },
			notice: Option.some("Could not reach the server. Check your connection and try again."),
		}

		run(
			refused,
			expect(selector("#reconnect")).toBeEnabled(),
			expect(selector("#rejoin-room")).toBeEnabled(),
		)
	})

	it("offers only a full reload when the room sent a view for another seat", () => {
		const mismatch: OnlineModel = {
			...at(rollGame, "A"),
			connection: { kind: "stopped", reason: "seat-mismatch" },
		}

		run(
			mismatch,
			expect(selector("#reload-room")).toHaveText("Reload the room"),
			expect(selector("#reconnect")).not.toExist(),
			expect(selector("#rejoin-room")).not.toExist(),
		)
	})
})

describe("online refused rooms", () => {
	const refused = (refusal: string): OnlineModel => ({
		...at(rollGame, "A"),
		connection: { kind: "refused", refusal },
	})

	it("offers Join again and Reconnect for ambiguous seat cookies", () => {
		run(
			refused("ambiguous-seat"),
			expect(selector("#online-status .connection")).toHaveText("The room refused this browser."),
			expect(selector("#rejoin-room")).toBeEnabled(),
			expect(selector("#reconnect")).toBeEnabled(),
			expect(selector("#reload-room")).not.toExist(),
			expect(selector("#back-online")).not.toExist(),
		)
	})

	for (const refusal of ["no-room", "started", "seat-taken"])
		it(`offers only Back to online for ${refusal}`, () => {
			run(
				refused(refusal),
				expect(selector("#back-online")).toHaveText("Back to online"),
				expect(selector("#back-online")).toHaveAttr("href", "/online"),
				expect(selector("#rejoin-room")).not.toExist(),
				expect(selector("#reconnect")).not.toExist(),
				expect(selector("#reload-room")).not.toExist(),
			)
		})

	it("offers only Reload the room for a refused origin", () => {
		run(
			refused("forbidden-origin"),
			expect(selector("#reload-room")).toHaveText("Reload the room"),
			expect(selector("#rejoin-room")).not.toExist(),
			expect(selector("#reconnect")).not.toExist(),
			expect(selector("#back-online")).not.toExist(),
		)
	})

	it("offers Reconnect and Join again when the room refuses the socket of a held seat", () => {
		run(
			{ ...at(rollGame, "A"), connection: { kind: "stopped", reason: "socket-refused" } },
			expect(selector("#online-status .connection")).toHaveText(
				"Disconnected: the room refuses this browser's connection.",
			),
			expect(selector("#reconnect")).toBeEnabled(),
			expect(selector("#rejoin-room")).toHaveText("Join again"),
			expect(selector("#reload-room")).not.toExist(),
		)
	})

	it("disables Reconnect and Join again while a probe claim is in flight", () => {
		run(
			{
				...at(rollGame, "A"),
				connection: { kind: "waiting", epoch: 4, attempt: 4 },
				request: { kind: "probing" },
			},
			expect(selector("#reconnect")).toBeDisabled(),
			expect(selector("#rejoin-room")).toBeDisabled(),
		)
	})
})

describe("online card controls", () => {
	it("keeps the card section with buy and play disabled behind this seat's own open offer", () => {
		run(
			at(offerGame(), "A"),
			expect(selector("#trade-close-proposer")).toExist(),
			expect(selector("#buy-development")).toBeDisabled(),
			expect(selector("#reveal-development")).toExist(),
			expectAll(all.selector('button[id^="development-open-"]')).toHaveCount(0),
		)
	})

	it("matches trunk in hot-seat: the panel follows the acting seat while an offer is open", () => {
		const game = offerGame()

		// Trunk hot-seat projects for the acting seat, which is the offer's recipient.
		assert(actingSeat({ game })).toBe("B")

		scene(
			{ update, view },
			given({ ...init(board).model, session: { kind: "playing", game } }),
			expect(selector("#trade-close-recipient")).toExist(),
			expect(selector("#buy-development")).not.toExist(),
		)
	})

	it("disables buying while an action awaits the room", () => {
		const actions = at(purchaseGame(), "A")

		run(actions, expect(selector("#buy-development")).toBeEnabled())
		run(
			{ ...actions, pending: Option.some(4) },
			expect(selector("#buy-development")).toBeDisabled(),
		)
	})

	/** The states in which no turn control may send: a reply pending, or no open socket. */
	const blocked = (model: OnlineModel): ReadonlyArray<readonly [string, OnlineModel]> => [
		["an action awaits the room", { ...model, pending: Option.some(4) }],
		[
			"the socket is reconnecting",
			{ ...model, connection: { kind: "waiting", epoch: 1, attempt: 1 } },
		],
		[
			"the socket is connecting",
			{ ...model, connection: { kind: "connecting", epoch: 2, attempt: 1, seated: true } },
		],
		["the room is unavailable", { ...model, connection: { kind: "unavailable" } }],
		["the tab has stopped", { ...model, connection: { kind: "stopped", reason: "seat-unknown" } }],
	]

	/** Seat A's own view of `game`, with its development hand revealed and `choice` drafted. */
	const revealed = (game: Game, choice: Option.Option<PlayDevelopmentAttempt>): OnlineModel => {
		const model = at(game, "A")
		const view = projectFor({ game, viewer: "A" })
		const expected = { generation: view.generation, revision: view.revision, seat: view.own.id }

		return { ...model, developmentHand: Option.some({ id: 1, expected, choice }) }
	}

	const knight = revealed(developmentGame({ card: "knight", beforeRoll: false }), Option.none())
	const monopolyGame = developmentGame({ card: "monopoly", beforeRoll: false })

	const monopoly = revealed(
		monopolyGame,
		Array.findFirst(
			developmentAttempts(projectFor({ game: monopolyGame, viewer: "A" })).plays,
			play => play.kind === "play-monopoly",
		),
	)

	it("enables buy and every play while connected and idle, with the roll and end-turn controls", () => {
		run(at(purchaseGame(), "A"), expect(selector("#buy-development")).toBeEnabled())
		run(knight, expect(role("button", { name: "Play knight" })).toBeEnabled())
		run(
			monopoly,
			expect(role("button", { name: "Play selected card" })).toBeEnabled(),
			expect(role("button", { name: "End turn" })).toBeEnabled(),
		)
	})

	for (const [label, model] of blocked(at(purchaseGame(), "A")))
		it(`disables buying, like ending the turn, while ${label}`, () => {
			run(
				model,
				expect(selector("#buy-development")).toBeDisabled(),
				expect(role("button", { name: "End turn" })).toBeDisabled(),
			)
		})

	for (const [label, model] of blocked(knight))
		it(`disables playing a card while ${label}`, () => {
			run(model, expect(role("button", { name: "Play knight" })).toBeDisabled())
		})

	for (const [label, model] of blocked(monopoly))
		it(`disables playing a chosen card while ${label}`, () => {
			run(model, expect(role("button", { name: "Play selected card" })).toBeDisabled())
		})

	it("keeps hot-seat as on trunk: buy enabled, and the section hidden while a board generates", () => {
		const game = purchaseGame()
		const local = { ...init(game.board).model, session: { kind: "playing", game } } as const

		scene({ update, view }, given(local), expect(selector("#buy-development")).toBeEnabled())
		scene(
			{ update, view },
			given({ ...local, pendingBoard: Option.some({ generation: 1, seed: 7 }) }),
			expect(selector("#buy-development")).not.toExist(),
		)
	})
})

describe("online seven", () => {
	it("gives the discard editor only to each discarding seat, in order", () => {
		const game = discardGame()

		for (const viewer of seats)
			run(
				at(game, viewer),
				viewer === "B"
					? expect(selector("#discard-brick")).toExist()
					: expect(selector("#discard-brick")).not.toExist(),
			)

		const turn = projectFor({ game, viewer: "B" }).turn

		// Abort the test when the fixture does not owe seat B's discard.
		if (turn.kind !== "discarding") throw new Error("Expected seat B to discard")

		const discarded = attemptTurn({
			game,
			attempt: {
				kind: "discard",
				expected: turn.expected,
				cards: { lumber: 1, wool: 1, grain: 1, brick: 1, ore: 1 },
			},
		})

		// Abort the test when the engine refuses the fixture discard.
		if (discarded.kind !== "accepted") throw new Error("Expected the discard to apply")

		for (const viewer of seats)
			run(
				at(discarded.game, viewer),
				viewer === "C"
					? expect(selector("#discard-brick")).toExist()
					: expect(selector("#discard-brick")).not.toExist(),
				expectAll(all.selector(".seat-summary dl")).toHaveCount(1),
			)
	})

	it("lets only the roller move the robber and then choose a victim", () => {
		for (const viewer of seats) {
			run(
				at(robberGame(), viewer),
				viewer === "A"
					? expect(text("Robber hex target")).toExist()
					: expect(selector("#placement-target")).not.toExist(),
			)

			run(
				at(victimGame(), viewer),
				viewer === "A"
					? expect(selector("#victim-0")).toHaveText("Steal from seat B (5 cards)")
					: expect(selector("#victim-0")).not.toExist(),
			)
		}
	})
})

describe("online trade", () => {
	it("lets the responder accept, counter, or decline, the proposer cancel, and the third seat only read", () => {
		const game = offerGame()

		run(
			at(game, "B"),
			expect(selector("#trade-close-recipient")).toHaveText("Decline as seat B"),
			expect(role("button", { name: "Counter as seat B" })).toExist(),
			expect(selector("#trade-close-proposer")).not.toExist(),
		)

		run(
			at(game, "A"),
			expect(selector("#trade-close-proposer")).toHaveText("Cancel as seat A"),
			expect(selector("#trade-close-recipient")).not.toExist(),
		)

		run(
			at(game, "C"),
			expect(selector(".trade-controls")).toHaveText(
				"Seat A offers seat B: give 1 brick; request 1 ore. Only acceptance moves cards.",
			),
			expectAll(all.selector(".trade-controls button")).toHaveCount(0),
		)
	})

	it("opens a counteroffer editor in the responder's tab", () => {
		run(
			at(offerGame(), "B"),
			click(role("button", { name: "Counter as seat B" })),
			Command.resolve(FocusOnline, Message.CompletedPlacementFocus()),
			expect(selector("#trade-give-lumber")).toExist(),
			expect(text("Editing counter as seat B to seat A.")).toExist(),
		)
	})

	it("keeps every fixture view to its own seat", () => {
		for (const game of [discardGame(), robberGame(), victimGame(), offerGame()])
			for (const viewer of seats) assert(projectFor({ game, viewer }).own.id).toBe(viewer)
	})
})
