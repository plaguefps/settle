import { attemptTurn, projectFor, type Game, type SeatId } from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Scene } from "effect/ui/testing"
import { expect as assert, describe, it } from "vite-plus/test"
import { developmentGame } from "../../test/development-fixture"
import { purchaseGame } from "../../test/game-fixture"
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
} from "../../test/room-fixture"
import { css, sceneOf, text, type Tab } from "../../test/scene"
import { victoryGame } from "../../test/victory-fixture"
import { ClockPanel } from "../components/clock"
import { Message } from "./message"
import {
	ClaimSeat,
	CreateRoom,
	inactiveText,
	initApp,
	probeAfter,
	ProbeSeat,
	removedText,
	type AppModel,
} from "./root"

const seats = ["A", "B", "C"] as const satisfies ReadonlyArray<SeatId>

const at = (game: Game, viewer: SeatId) => seatedWith(frameOf({ game, viewer, version: 7 }))

const { role } = HtmlLocator

const run = (model: AppModel, steps: (s: Tab) => Tab) => sceneOf({ model, steps })

const board = await Effect.runPromise(createBaseBoard({ seed: 2025 }))

describe("lobby", () => {
	it("shows a refused start where the host can read it", () => {
		const lobby: AppModel = {
			...initApp({ origin, code: Option.some(code) }),
			connection: { kind: "open", epoch: 1, attempt: 0 },
			seat: Option.some("A"),
			held: Option.some({
				kind: "view",
				clocks: [],
				absent: [],
				bots: [],
				overBots: [],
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

		run(lobby, s =>
			s
				.expect(role("heading", { name: "Room lobby" }))
				.toExist()
				.expect(css("#lobby-error"))
				.toHaveText("The game needs seats A to C or A to D claimed before it can start.")
				.expect(css("#start-game"))
				.toHaveText("Start game with 3 seats"),
		)
	})

	it("offers Reconnect and Join again when the room forgets the seat", () => {
		const forgotten: AppModel = {
			...at(rollGame, "B"),
			connection: { kind: "stopped", reason: "seat-unknown" },
		}

		run(forgotten, s =>
			s
				.expect(css("#reconnect"))
				.toExist()
				.expect(css("#rejoin-room"))
				.toHaveText("Join again")
				.expect(css('#status-banner [data-slot="connection"]'))
				.toHaveText("Disconnected from the room."),
		)
	})
})

describe("seat removal", () => {
	const lobbyAs = (
		viewer: SeatId,
		claimed: ReadonlyArray<SeatId>,
		bots: ReadonlyArray<SeatId> = [],
	): AppModel => ({
		...initApp({ origin, code: Option.some(code) }),
		connection: { kind: "open", epoch: 1, attempt: 0 },
		seat: Option.some(viewer),
		held: Option.some({
			kind: "view",
			clocks: [],
			absent: [],
			bots,
			overBots: [],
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
		run(lobbyAs("A", ["A", "B", "C"]), s =>
			s
				.expect(role("button", { name: "Remove seat B" }))
				.toBeDisabled(false)
				.expect(role("button", { name: "Remove seat C" }))
				.toBeDisabled(false)
				.expect(css("#remove-seat-A"))
				.toBeAbsent()
				.expect(css("#remove-seat-D"))
				.toBeAbsent()
				.expect(css('button[id^="remove-seat-"]'))
				.toHaveCount(2),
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
			run(model, s =>
				s
					.expect(role("button", { name: "Remove seat B" }))
					.toBeDisabled()
					.expect(css("#start-game"))
					.toBeDisabled(),
			)
		})

	it("offers the host a bot for a free seat, and marks and removes the ones seated", () => {
		run(lobbyAs("A", ["A", "B", "C"], ["B"]), s =>
			s
				.expect(css("#add-bot"))
				.toHaveText("Add a bot")
				.expect(css("#add-bot"))
				.toBeDisabled(false)
				.expect(text("Seat B: bot"))
				.toExist()
				.expect(text("Seat C: taken"))
				.toExist()
				.expect(role("button", { name: "Remove seat B" }))
				.toBeDisabled(false)
				.expect(css("#start-game"))
				.toHaveText("Start game with 3 seats"),
		)
		run(lobbyAs("A", ["A", "B", "C", "D"], ["B", "C", "D"]), s =>
			s
				.expect(css("#add-bot"))
				.toBeDisabled()
				.expect(css("#start-game"))
				.toHaveText("Start game with 4 seats"),
		)
		run({ ...lobbyAs("A", ["A"]), pending: Option.some(2) }, s =>
			s.expect(css("#add-bot")).toBeDisabled(),
		)
	})

	it("shows a guest which seats are bots, with no control to add one", () => {
		run(lobbyAs("C", ["A", "B", "C"], ["B"]), s =>
			s.expect(text("Seat B: bot")).toExist().expect(css("#add-bot")).toBeAbsent(),
		)
	})

	it("tells a host without a room that bots can fill the seats", () => {
		run(initApp({ origin, code: Option.none() }), s =>
			s
				.expect(
					text(
						"Create a private room, then invite friends with its link, or fill the other seats with bots and play alone. Each browser plays its own seat and sees only its own hand.",
					),
				)
				.toExist(),
		)
	})

	it("gives the host a Remove control during a game on the seats players took from bots", () => {
		const held = frameOf({ game: rollGame, viewer: "A", version: 7 })
		const host = seatedWith({ ...held, bots: ["C"], overBots: ["B"] })

		run(host, s =>
			s
				.expect(role("button", { name: "Remove seat B" }))
				.toBeDisabled(false)
				.expect(css('button[id^="remove-seat-"]'))
				.toHaveCount(1)
				.expect(text(/^Seat C \(.*\) \(bot\)$/))
				.toExist()
				.expect(text(/^Seat B \([a-z]*\)$/))
				.toExist(),
		)
		run({ ...host, pending: Option.some(2) }, s =>
			s.expect(role("button", { name: "Remove seat B" })).toBeDisabled(),
		)

		for (const without of [
			seatedWith({ ...held, bots: ["B", "C"] }),
			seatedWith({
				...frameOf({ game: rollGame, viewer: "C", version: 7 }),
				overBots: ["B"],
			}),
			seatedWith({ ...frameOf({ game: victoryGame(), viewer: "A", version: 7 }), overBots: ["B"] }),
		])
			run(without, s => s.expect(css('button[id^="remove-seat-"]')).toHaveCount(0))
	})

	it("shows guests no Remove control", () => {
		run(lobbyAs("B", ["A", "B", "C"]), s =>
			s.expect(css('button[id^="remove-seat-"]')).toHaveCount(0),
		)
	})

	for (const [claimed, open] of [
		[["A", "C", "D"], "B"],
		[["A", "C"], "B"],
		[["A", "B", "D"], "C"],
	] as const)
		it(`names the open seat a removal left between taken seats (${Array.join(claimed, ", ")})`, () => {
			run(lobbyAs("A", claimed), s =>
				s
					.expect(css("#start-game"))
					.toBeDisabled()
					.expect(
						text(
							`Seat ${open} is open; the next player to join takes it, or a bot can fill it. A game needs seats A to C or A to D taken.`,
						),
					)
					.toExist(),
			)
		})

	it("keeps the plain player-count hint when no seat is skipped", () => {
		run(lobbyAs("A", ["A", "B"]), s =>
			s
				.expect(
					text(
						"A game needs three or four seats taken. Share the invite link below, or add bots and play alone.",
					),
				)
				.toExist(),
		)
	})

	it("tells a removed player why, with only the way to start a new room", () => {
		run(
			{
				...lobbyAs("B", ["A", "B", "C"]),
				seat: Option.none(),
				held: Option.none(),
				connection: { kind: "stopped", reason: "removed" },
				notice: Option.some(removedText),
			},
			s =>
				s
					.expect(css('#status-banner [data-slot="connection"]'))
					.toHaveText("Removed from the room.")
					.expect(css('#status-banner [data-slot="notice"]'))
					.toHaveText("The host removed you from the room.")
					.expect(css("#new-room"))
					.toHaveAttribute("href", "/")
					.expect(css("#rejoin-room"))
					.toBeAbsent()
					.expect(css("#reconnect"))
					.toBeAbsent()
					.expect(css("#join-room"))
					.toBeAbsent()
					.expect(css("#reload-room"))
					.toBeAbsent()
					.expect(css("#copy-invite"))
					.toBeAbsent()
					.expect(css("button"))
					.toHaveCount(0)
					.expect(
						text(
							"You are no longer in this room. To play again, open the invite link the host sends you.",
						),
					)
					.toExist(),
		)
	})
})

describe("dead ends", () => {
	it("tells a player disconnected for inactivity why, and offers only Join again", () => {
		run(
			{
				...at(rollGame, "A"),
				connection: { kind: "stopped", reason: "inactive" },
				notice: Option.some(inactiveText),
			},
			s =>
				s
					.expect(css('#status-banner [data-slot="connection"]'))
					.toHaveText("Disconnected for inactivity.")
					.expect(css('#status-banner [data-slot="notice"]'))
					.toHaveText(inactiveText)
					.expect(css("#rejoin-room"))
					.toHaveText("Join again")
					.expect(css("#rejoin-room"))
					.toBeDisabled(false)
					.expect(css("#reconnect"))
					.toBeAbsent()
					.expect(css("#reload-room"))
					.toBeAbsent()
					.expect(css("#new-room"))
					.toBeAbsent()
					.click(css("#rejoin-room"))
					.expect(css('#status-banner [data-slot="connection"]'))
					.toHaveText("Connecting to the room."),
		)
	})

	it("remounts the clock panel for a newer view or new clocks, and keeps it for the same ones", () => {
		const roll = {
			decision: "roll",
			seats: ["A"],
			timer: { kind: "running", deadline: 0, left: 10_000 },
		} as const

		const keyAt = (version: number, left: number) => {
			const keys: Array<string> = []

			run(
				seatedWith({
					...frameOf({ game: rollGame, viewer: "A", version }),
					clocks: [{ ...roll, timer: { ...roll.timer, left } }],
				}),
				s => {
					keys.push(...Array.map(Scene.children(s.view, ClockPanel), child => child.key))

					return s
				},
			)

			return keys
		}

		assert(keyAt(7, 10_000)).toEqual(keyAt(7, 10_000))
		assert(keyAt(8, 10_000)).not.toEqual(keyAt(7, 10_000))
		assert(keyAt(7, 9_000)).not.toEqual(keyAt(7, 10_000))
	})

	it("shows every seat which seats are away and that the bot plays them", () => {
		const clocks = [{ decision: "trade", seats: ["B"], timer: { kind: "bot" } }] as const
		const panel = { clocks, absent: ["B"], bots: [], finished: false } as const

		// The page hands the held view's clocks and absent seats to its clock panel.
		run(
			seatedWith({
				...frameOf({ game: rollGame, viewer: "A", version: 7 }),
				absent: ["B"],
				clocks,
			}),
			s => {
				assert(Array.map(Scene.children(s.view, ClockPanel), child => child.props)).toEqual([panel])

				return s
			},
		)

		Effect.gen(function* () {
			const s = yield* HtmlScene.make(ClockPanel, panel)

			s.expect(
				text("Seat B is away: its turn ran out of time. A bot plays it until it joins again."),
			)
				.toExist()
				.expect(text("Seat B to answer the trade offer: the bot is playing."))
				.toExist()
		}).pipe(Effect.scoped, Effect.runSync)
	})

	it("shows every seat which seats are bots, as playing and never as away", () => {
		const clocks = [{ decision: "roll", seats: ["B"], timer: { kind: "bot" } }] as const
		const panel = { clocks, absent: [], bots: ["B"], finished: false } as const

		run(
			seatedWith({
				...frameOf({ game: rollGame, viewer: "A", version: 7 }),
				bots: ["B"],
				clocks,
			}),
			s => {
				assert(Array.map(Scene.children(s.view, ClockPanel), child => child.props)).toEqual([panel])

				return s
					.expect(css('[aria-label="Seat B (blue) (bot)"] h2'))
					.toHaveText("Seat B (blue) (bot)")
					.expect(css('[aria-label="Seat A (red)"] h2'))
					.toHaveText("Seat A (red)")
			},
		)

		Effect.gen(function* () {
			const s = yield* HtmlScene.make(ClockPanel, panel)

			s.expect(text("Seat B to roll: the bot is playing."))
				.toExist()
				.expect(
					text("Seat B is away: its turn ran out of time. A bot plays it until it joins again."),
				)
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.runSync)
	})

	it("shows Reconnect and Join again after a failed rejoin while the server is down", () => {
		const refused: AppModel = {
			...at(rollGame, "A"),
			connection: { kind: "stopped", reason: "seat-unknown" },
			notice: Option.some("Could not reach the server. Check your connection and try again."),
		}

		run(refused, s =>
			s
				.expect(css("#reconnect"))
				.toBeDisabled(false)
				.expect(css("#rejoin-room"))
				.toBeDisabled(false),
		)
	})

	it("offers only a full reload when the room sent a view for another seat", () => {
		const mismatch: AppModel = {
			...at(rollGame, "A"),
			connection: { kind: "stopped", reason: "seat-mismatch" },
		}

		run(mismatch, s =>
			s
				.expect(css("#reload-room"))
				.toHaveText("Reload the room")
				.expect(css("#reconnect"))
				.toBeAbsent()
				.expect(css("#rejoin-room"))
				.toBeAbsent(),
		)
	})
})

describe("refused rooms", () => {
	const refused = (refusal: string): AppModel => ({
		...at(rollGame, "A"),
		connection: { kind: "refused", refusal },
	})

	it("offers Join again and Reconnect for ambiguous seat cookies", () => {
		run(refused("ambiguous-seat"), s =>
			s
				.expect(css('#status-banner [data-slot="connection"]'))
				.toHaveText("The room refused this browser.")
				.expect(css("#rejoin-room"))
				.toBeDisabled(false)
				.expect(css("#reconnect"))
				.toBeDisabled(false)
				.expect(css("#reload-room"))
				.toBeAbsent()
				.expect(css("#new-room"))
				.toBeAbsent(),
		)
	})

	for (const refusal of ["no-room", "started", "seat-taken"])
		it(`offers only Start a new room for ${refusal}`, () => {
			run(refused(refusal), s =>
				s
					.expect(css("#new-room"))
					.toHaveText("Start a new room")
					.expect(css("#new-room"))
					.toHaveAttribute("href", "/")
					.expect(css("#rejoin-room"))
					.toBeAbsent()
					.expect(css("#reconnect"))
					.toBeAbsent()
					.expect(css("#reload-room"))
					.toBeAbsent(),
			)
		})

	it("offers only Reload the room for a refused origin", () => {
		run(refused("forbidden-origin"), s =>
			s
				.expect(css("#reload-room"))
				.toHaveText("Reload the room")
				.expect(css("#rejoin-room"))
				.toBeAbsent()
				.expect(css("#reconnect"))
				.toBeAbsent()
				.expect(css("#new-room"))
				.toBeAbsent(),
		)
	})

	it("offers Reconnect and Join again when the room refuses the socket of a held seat", () => {
		run({ ...at(rollGame, "A"), connection: { kind: "stopped", reason: "socket-refused" } }, s =>
			s
				.expect(css('#status-banner [data-slot="connection"]'))
				.toHaveText("Disconnected: the room refuses this browser's connection.")
				.expect(css("#reconnect"))
				.toBeDisabled(false)
				.expect(css("#rejoin-room"))
				.toHaveText("Join again")
				.expect(css("#reload-room"))
				.toBeAbsent(),
		)
	})

	it("disables Reconnect and Join again while a probe claim is in flight", () => {
		run(
			{
				...at(rollGame, "A"),
				connection: { kind: "waiting", epoch: 4, attempt: 4 },
				requesting: true,
			},
			s => s.expect(css("#reconnect")).toBeDisabled().expect(css("#rejoin-room")).toBeDisabled(),
		)
	})
})

describe("requests in flight", () => {
	it("names a running create on its button until the room refuses it", () => {
		run(initApp({ origin, code: Option.none() }), s =>
			s
				.expect(css("#create-room"))
				.toHaveText("Create a room")
				.click(css("#create-room"))
				.expect(css("#create-room"))
				.toHaveText("Creating room…")
				.expect(css("#create-room"))
				.toBeDisabled()
				.resolve(CreateRoom, Message.FailedCreateRoom({ reason: "network" }))
				.expect(css("#create-room"))
				.toHaveText("Create a room")
				.expect(css("#create-room"))
				.toBeDisabled(false),
		)
	})

	it("names a running claim on the join button until the room refuses it", () => {
		run({ ...initApp({ origin, code: Option.some(code) }), connection: { kind: "idle" } }, s =>
			s
				.expect(css("#join-room"))
				.toHaveText("Join this room")
				.click(css("#join-room"))
				.expect(css("#join-room"))
				.toHaveText("Joining…")
				.expect(css("#join-room"))
				.toBeDisabled()
				.resolve(ClaimSeat, Message.RefusedClaim({ reason: "started" }))
				.expect(css("#join-room"))
				.toHaveText("Join this room")
				.expect(css("#join-room"))
				.toBeDisabled(false),
		)
	})

	it("names a running claim on Join again, and never a probe the tab sent by itself", () => {
		run({ ...at(rollGame, "A"), connection: { kind: "stopped", reason: "seat-unknown" } }, s =>
			s
				.click(css("#rejoin-room"))
				.expect(css("#rejoin-room"))
				.toHaveText("Joining…")
				.resolve(ClaimSeat, Message.RefusedClaim({ reason: "network" }))
				.expect(css("#rejoin-room"))
				.toHaveText("Join again"),
		)

		run(
			{
				...at(rollGame, "A"),
				connection: { kind: "connecting", epoch: 4, attempt: 3, seated: true },
				refusals: { unopened: probeAfter - 1, confirmed: false },
			},
			s => {
				const socket = Option.getOrThrow(Array.head(s.current.subscriptions()))

				return s
					.subscription(socket, Message.FailedSocket({ epoch: 4 }))
					.expect(css("#rejoin-room"))
					.toHaveText("Join again")
					.expect(css("#rejoin-room"))
					.toBeDisabled()
					.resolve(ProbeSeat, Message.RefusedProbe({ reason: "started" }))
					.expect(css('#status-banner [data-slot="connection"]'))
					.toHaveText("The room refused this browser.")
			},
		)
	})
})

describe("card controls", () => {
	it("keeps the card section with buy and play disabled behind this seat's own open offer", () => {
		run(at(offerGame(), "A"), s =>
			s
				.expect(css("#trade-close-proposer"))
				.toExist()
				.expect(css("#buy-development"))
				.toBeDisabled()
				.expect(text(/^knight: \d+ ready; \d+ bought this turn$/))
				.toExist()
				.expect(css('button[id^="development-open-"]'))
				.toHaveCount(0),
		)
	})

	it("disables buying while an action awaits the room", () => {
		const actions = at(purchaseGame(), "A")

		run(actions, s => s.expect(css("#buy-development")).toBeDisabled(false))
		run({ ...actions, pending: Option.some(4) }, s =>
			s.expect(css("#buy-development")).toBeDisabled(),
		)
	})

	/** The states in which no turn control may send: a reply pending, or no open socket. */
	const blocked = (model: AppModel): ReadonlyArray<readonly [string, AppModel]> => [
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

	const knight = at(developmentGame({ card: "knight", beforeRoll: false }), "A")

	it("enables buy and every play while connected and idle, with the roll and end-turn controls", () => {
		run(at(purchaseGame(), "A"), s => s.expect(css("#buy-development")).toBeDisabled(false))
		run(knight, s => s.expect(role("button", { name: "Play knight" })).toBeDisabled(false))
		run(knight, s => s.expect(role("button", { name: "End turn" })).toBeDisabled(false))
	})

	for (const [label, model] of blocked(at(purchaseGame(), "A")))
		it(`disables buying, like ending the turn, while ${label}`, () => {
			run(model, s =>
				s
					.expect(css("#buy-development"))
					.toBeDisabled()
					.expect(role("button", { name: "End turn" }))
					.toBeDisabled(),
			)
		})

	for (const [label, model] of blocked(knight))
		it(`disables playing a card while ${label}`, () => {
			run(model, s => s.expect(role("button", { name: "Play knight" })).toBeDisabled())
		})
})

describe("seven", () => {
	it("gives the discard editor to every owing seat at once and keeps it for a seat still owing", () => {
		const game = discardGame()

		for (const viewer of seats)
			run(at(game, viewer), s =>
				(viewer === "B" || viewer === "C"
					? s.expect(css("#discard-brick")).toExist()
					: s.expect(css("#discard-brick")).toBeAbsent()
				)
					.expect(css('[data-slot="seat-summary"] dl'))
					.toHaveCount(1),
			)

		const turn = projectFor({ game, viewer: "C" }).turn

		// Abort the test when the fixture does not owe seat C's discard.
		if (turn.kind !== "discarding") throw new Error("Expected seat C to discard")

		// The later roster seat discards first.
		const discarded = attemptTurn({
			game,
			attempt: {
				kind: "discard",
				expected: turn.expected,
				cards: { lumber: 1, wool: 1, grain: 1, brick: 1, ore: 0 },
			},
		})

		// Abort the test when the engine refuses the fixture discard.
		if (discarded.kind !== "accepted") throw new Error("Expected the discard to apply")

		for (const viewer of seats)
			run(at(discarded.game, viewer), s =>
				(viewer === "B"
					? s.expect(css("#discard-brick")).toExist()
					: s.expect(css("#discard-brick")).toBeAbsent()
				)
					.expect(css('[data-slot="seat-summary"] dl'))
					.toHaveCount(1),
			)
	})

	it("lets only the roller move the robber and then choose a victim", () => {
		for (const viewer of seats) {
			run(at(robberGame(), viewer), s =>
				viewer === "A"
					? s.expect(text("Robber hex target")).toExist()
					: s.expect(css("#placement-target")).toBeAbsent(),
			)

			run(at(victimGame(), viewer), s =>
				viewer === "A"
					? s.expect(css("#victim-0")).toHaveText("Steal from seat B (5 cards)")
					: s.expect(css("#victim-0")).toBeAbsent(),
			)
		}
	})
})

describe("trade", () => {
	it("lets the responder accept, counter, or decline, the proposer cancel, and the third seat only read", () => {
		const game = offerGame()

		run(at(game, "B"), s =>
			s
				.expect(text("Seat A offers you 1 brick for your 1 ore."))
				.toExist()
				.expect(css("#trade-close-recipient"))
				.toHaveText("Decline as seat B")
				.expect(role("button", { name: "Counter as seat B" }))
				.toExist()
				.expect(css("#trade-close-proposer"))
				.toBeAbsent(),
		)

		run(at(game, "A"), s =>
			s
				.expect(css("#trade-close-proposer"))
				.toHaveText("Cancel as seat A")
				.expect(css("#trade-close-recipient"))
				.toBeAbsent(),
		)

		run(at(game, "C"), s =>
			s
				.expect(css('[data-slot="trade-controls"]'))
				.toHaveText(
					"Seat A offers seat B: give 1 brick; request 1 ore. Only acceptance moves cards.",
				)
				.expect(css('[data-slot="trade-controls"] button'))
				.toHaveCount(0),
		)
	})

	it("keeps every fixture view to its own seat", () => {
		for (const game of [discardGame(), robberGame(), victimGame(), offerGame()])
			for (const viewer of seats) assert(projectFor({ game, viewer }).own.id).toBe(viewer)
	})
})
