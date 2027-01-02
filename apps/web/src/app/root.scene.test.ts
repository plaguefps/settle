import {
	attemptTurn,
	createSetup,
	projectFor,
	projectPlacement,
	type Game,
	type SeatId,
	type TradeResponse,
} from "@settle/game-engine"
import { createBaseBoard } from "@settle/game-model"
import { standardColors, type RoomSettings, standardSettings } from "@settle/protocol"
import { Array, Effect, Option } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { Scene } from "effect/ui/testing"
import { expect as assert, describe, it } from "vite-plus/test"
import { focusing } from "../../test/fakes/fake-room"
import { developmentGame } from "../../test/fixtures/development-fixture"
import { purchaseGame } from "../../test/fixtures/game-fixture"
import {
	colorName,
	code,
	discardGame,
	frameOf,
	offerGame,
	origin,
	robberGame,
	rollGame,
	seatedWith,
	victimGame,
} from "../../test/fixtures/room-fixture"
import { victoryGame } from "../../test/fixtures/victory-fixture"
import { css, sceneOf, text, type Tab } from "../../test/harness/scene"
import { ClockPanel } from "../components/table/clock"
import { Message } from "./message"
import { ActionPanel } from "./refs"
import {
	ClaimSeat,
	CreateRoom,
	inactiveText,
	movedText,
	initApp,
	probeAfter,
	ProbeSeat,
	removedText,
	SendFrame,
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
				kind: "snapshot",
				clocks: [],
				absent: [],
				bots: [],
				profiles: [],
				colors: standardColors,
				settings: standardSettings,
				blocked: [],
				version: 3,
				stage: {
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
			placementError: Option.some("Red, Blue and Orange must be taken before the game can start."),
		}

		run(lobby, s =>
			s
				.expect(role("heading", { name: "Room lobby" }))
				.toExist()
				.expect(css("#lobby-error"))
				.toHaveText("Red, Blue and Orange must be taken before the game can start.")
				.expect(css("#start-game"))
				.toHaveText("Start game with 3 players"),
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

describe("the colours a room drew", () => {
	const colors = { A: "white", B: "orange", C: "red", D: "blue" } as const

	it("names and paints the seats by them", () => {
		const snapshot = frameOf({ game: rollGame, viewer: "A", version: 7 })

		run(seatedWith({ ...snapshot, colors }), s =>
			s
				.expect(css('[aria-label="Orange"]'))
				.toExist()
				.expect(css('[aria-label="Red"]'))
				.toExist()
				.expect(css('[aria-label="Blue"]'))
				.toBeAbsent(),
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
			kind: "snapshot",
			clocks: [],
			absent: [],
			bots,
			profiles: [],
			colors: standardColors,
			settings: standardSettings,
			blocked: [],
			version: 3,
			stage: {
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
				.expect(role("button", { name: "Remove Blue" }))
				.toHaveAttribute("aria-disabled", false)
				.expect(role("button", { name: "Remove Orange" }))
				.toHaveAttribute("aria-disabled", false)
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
					.expect(role("button", { name: "Remove Blue" }))
					.toHaveAttribute("aria-disabled", "true")
					.expect(css("#start-game"))
					.toHaveAttribute("aria-disabled", "true"),
			)
		})

	it("offers the host a bot for a free seat, and marks and removes the ones seated", () => {
		run(lobbyAs("A", ["A", "B", "C"], ["B"]), s =>
			s
				.expect(css("#add-bot"))
				.toHaveText("Seat a bot")
				.expect(css("#add-bot"))
				.toHaveAttribute("aria-disabled", false)
				.expect(css("#seat-B"))
				.toHaveText("Blue bot×")
				.expect(text("Orange"))
				.toExist()
				.expect(role("button", { name: "Remove Blue" }))
				.toHaveAttribute("aria-disabled", false)
				.expect(css("#start-game"))
				.toHaveText("Start game with 3 players"),
		)
		run(lobbyAs("A", ["A", "B", "C", "D"], ["B", "C", "D"]), s =>
			s
				.expect(css("#add-bot"))
				.toBeAbsent()
				.expect(css("#start-game"))
				.toHaveText("Start game with 4 players"),
		)
		run({ ...lobbyAs("A", ["A"]), pending: Option.some(2) }, s =>
			s.expect(css("#add-bot")).toHaveAttribute("aria-disabled", "true"),
		)
	})

	it("shows a guest which seats are bots, with no control to add one", () => {
		run(lobbyAs("C", ["A", "B", "C"], ["B"]), s =>
			s
				.expect(text("Blue bot"))
				.toExist()
				.expect(css('#seat-B [data-slot="avatar"]'))
				.toExist()
				.expect(css('#seat-C [data-slot="avatar"]'))
				.toBeAbsent()
				.expect(css("#add-bot"))
				.toBeAbsent(),
		)
	})

	it("tells a host without a room that bots can fill the seats", () => {
		run(initApp({ origin, code: Option.none() }), s =>
			s
				.expect(
					text(
						"Clear the table and deal an island. Three or four can play, and bots take any empty chair.",
					),
				)
				.toExist(),
		)
	})

	it("shows every seat the settings, and only the host the means to change them", () => {
		const controls = [
			"points-to-win",
			"turn-timer",
			"card-limit",
			"friendly-robber",
			"hide-bank-cards",
		]

		const shows = (settings: RoomSettings, viewer: SeatId) => {
			const model = lobbyAs(viewer, ["A", "B", "C"])

			return {
				...model,
				held: Option.map(model.held, held => ({ ...held, settings })),
			}
		}

		run(shows(standardSettings, "A"), s => {
			s.expect(role("slider", { name: "Points to win" }))
				.toHaveAttribute("aria-valuetext", "10 points")
				.expect(role("slider", { name: "Turn timer" }))
				.toHaveAttribute("aria-valuetext", "60 seconds")
				.expect(role("slider", { name: "Card limit" }))
				.toHaveAttribute("aria-valuetext", "7 cards")
				.expect(role("switch", { name: "Friendly robber" }))
				.toHaveAttribute("aria-checked", "false")
				.expect(role("switch", { name: "Hide bank cards" }))
				.toHaveAttribute("aria-checked", "false")
				// There is nothing to put back.
				.expect(css("#usual-rules"))
				.toHaveAttribute("aria-disabled", "true")

			return s
		})

		const chosen = {
			pointsToWin: 14,
			cardLimit: 9,
			friendlyRobber: true,
			bankHidden: false,
			turnSeconds: 45,
		}

		run(shows(chosen, "A"), s =>
			s.expect(css("#usual-rules")).toHaveAttribute("aria-disabled", false),
		)

		run(shows(chosen, "B"), s => {
			for (const id of [...controls, "usual-rules"]) s.expect(css(`#${id}`)).toBeAbsent()

			for (const said of [
				"14 points",
				"More than buildings can give: it takes an award or a victory point card.",
				"45 seconds",
				"9 cards",
				"When a 7 is rolled, anyone with 10 or more discards half.",
				"The robber keeps off the tiles of players with fewer than 3 points.",
				"Everyone sees how many cards the bank has left.",
			])
				s.expect(text(said)).toExist()

			return s
		})
	})

	/** The host's lobby with a rule changed, so there is something to put back. */
	const changedLobby = (): AppModel => {
		const lobby = lobbyAs("A", ["A", "B", "C"])

		return {
			...lobby,
			held: Option.map(lobby.held, held => ({
				...held,
				settings: { ...standardSettings, turnSeconds: 90 },
			})),
		}
	}

	it("holds the settings still while the room is away or answers a start", () => {
		for (const state of [
			{ connection: { kind: "waiting", epoch: 1, attempt: 1 } },
			{ pending: Option.some(3), starting: Option.some(3) },
		] as const)
			run({ ...changedLobby(), ...state }, s =>
				s
					.expect(css("#turn-timer"))
					.toHaveAttribute("disabled", "")
					.expect(css("#friendly-robber"))
					.toHaveAttribute("aria-readonly", "true")
					.expect(css("#usual-rules"))
					.toHaveAttribute("aria-disabled", "true"),
			)
	})

	it("leaves the settings open while the room answers anything else", () => {
		run({ ...changedLobby(), pending: Option.some(3), starting: Option.some(2) }, s =>
			s
				.expect(css('#friendly-robber[aria-readonly="true"]'))
				.toHaveCount(0)
				.expect(css('#turn-timer[disabled=""]'))
				.toHaveCount(0)
				.expect(css("#usual-rules"))
				.toHaveAttribute("aria-disabled", false),
		)
	})

	it("keeps every control ready while the settings are on their way to the room", () => {
		const sharing = Option.some({ id: 3, settings: standardSettings })

		run({ ...changedLobby(), sharing }, s => {
			for (const id of ["start-game", "add-bot", "remove-seat-B", "usual-rules"])
				s.expect(css(`#${id}`)).toHaveAttribute("aria-disabled", false)

			return s
		})
	})

	it("shows guests no Remove control", () => {
		run(lobbyAs("B", ["A", "B", "C"]), s =>
			s.expect(css('button[id^="remove-seat-"]')).toHaveCount(0),
		)
	})

	for (const [claimed, open] of [
		[["A", "C", "D"], "B"],
		[["A", "B", "D"], "C"],
	] as const)
		it(`names the open seat a removal left between taken seats (${Array.join(claimed, ", ")})`, () => {
			run(lobbyAs("A", claimed), s =>
				s
					.expect(css("#start-game"))
					.toHaveAttribute("aria-disabled", "true")
					.expect(text(`${colorName(open)}'s chair must be filled before you can start.`))
					.toExist(),
			)
		})

	it("keeps the plain player-count hint when no seat is skipped", () => {
		run(lobbyAs("A", ["A", "B"]), s =>
			s.expect(text("Send the link to friends, or seat bots. You need 1 more.")).toExist(),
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
					.toHaveAttribute("aria-disabled", false)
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

	it("tells a player who went on in another browser, and offers to play here", () => {
		run(
			{
				...at(rollGame, "A"),
				connection: { kind: "stopped", reason: "moved" },
				notice: Option.some(movedText),
			},
			s =>
				s
					.expect(css('#status-banner [data-slot="connection"]'))
					.toHaveText("Playing in another browser.")
					.expect(css('#status-banner [data-slot="notice"]'))
					.toHaveText(movedText)
					.expect(css("#rejoin-room"))
					.toHaveText("Play here")
					.expect(css("#reconnect"))
					.toBeAbsent(),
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

	it("marks the bots and the seats whose player is away", () => {
		const within = (seat: SeatId, slot: string) =>
			css(`[aria-label="${colorName(seat)}"] [data-slot="${slot}"]`)

		run(
			seatedWith({
				...frameOf({ game: rollGame, viewer: "A", version: 7 }),
				absent: ["B"],
				bots: ["C"],
				profiles: [],
				colors: standardColors,
			}),
			s =>
				s
					.expect(css('[aria-label="You"] [data-slot="tag"]'))
					.toBeAbsent()
					.expect(within("B", "tag"))
					.toHaveText("Away")
					.expect(within("B", "avatar"))
					.toBeAbsent()
					.expect(within("C", "tag"))
					.toHaveText("Bot")
					.expect(within("C", "avatar"))
					.toExist(),
		)
	})

	it("hides the connection banner only while connected with nothing to say, and keeps it in the page", () => {
		const banner = css("#status-banner")
		const quiet = at(rollGame, "A")

		run(quiet, s => s.expect(banner).toHaveAttribute("class", "sr-only"))
		run({ ...quiet, notice: Option.some("Connected to the room.") }, s =>
			s.expect(css('#status-banner[class="sr-only"]')).toBeAbsent(),
		)
		run({ ...quiet, connection: { kind: "waiting", epoch: 1, attempt: 1 } }, s =>
			s.expect(css('#status-banner[class="sr-only"]')).toBeAbsent(),
		)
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
				.toHaveAttribute("aria-disabled", false)
				.expect(css("#rejoin-room"))
				.toHaveAttribute("aria-disabled", false),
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
				.toHaveAttribute("aria-disabled", false)
				.expect(css("#reconnect"))
				.toHaveAttribute("aria-disabled", false)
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
				.toHaveAttribute("aria-disabled", false)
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
			s =>
				s
					.expect(css("#reconnect"))
					.toHaveAttribute("aria-disabled", "true")
					.expect(css("#rejoin-room"))
					.toHaveAttribute("aria-disabled", "true"),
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
				.toHaveAttribute("aria-disabled", "true")
				.resolve(CreateRoom, Message.FailedCreateRoom({ reason: "network" }))
				.expect(css("#create-room"))
				.toHaveText("Create a room")
				.expect(css("#create-room"))
				.toHaveAttribute("aria-disabled", false),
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
				.toHaveAttribute("aria-disabled", "true")
				.resolve(ClaimSeat, Message.RefusedClaim({ reason: "started" }))
				.expect(css("#join-room"))
				.toHaveText("Join this room")
				.expect(css("#join-room"))
				.toHaveAttribute("aria-disabled", false),
		)
	})

	it("asks a loaded tab to join only once the room says it holds no seat", () => {
		run(initApp({ origin, code: Option.some(code) }), s => {
			const socket = Option.getOrThrow(Array.head(s.current.subscriptions()))

			return s
				.subscription(socket, Message.FailedSocket({ epoch: 1 }))
				.expect(css("#join-room"))
				.toBeAbsent()
				.expect(css('#status-banner [data-slot="connection"]'))
				.toHaveText("Connecting to the room.")
				.resolve(ProbeSeat, Message.RefusedProbe({ reason: "no-seat" }))
				.expect(css("#join-room"))
				.toHaveText("Join this room")
		})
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
				connection: { kind: "connecting", epoch: 4, attempt: 3 },
				refusals: { unopened: probeAfter - 1, confirmed: false },
			},
			s => {
				const socket = Option.getOrThrow(Array.head(s.current.subscriptions()))

				return s
					.subscription(socket, Message.FailedSocket({ epoch: 4 }))
					.expect(css("#rejoin-room"))
					.toHaveText("Join again")
					.expect(css("#rejoin-room"))
					.toHaveAttribute("aria-disabled", "true")
					.resolve(ProbeSeat, Message.RefusedProbe({ reason: "started" }))
					.expect(css('#status-banner [data-slot="connection"]'))
					.toHaveText("The room refused this browser.")
			},
		)
	})
})

describe("card controls", () => {
	it("shows only the cards, the block and the way to cancel behind this seat's own open offer", () => {
		run(at(offerGame(), "A"), s =>
			s
				.expect(css("#trade-close-proposer"))
				.toExist()
				.expect(css("#block-all"))
				.toExist()
				.expect(css("#actions button"))
				.toHaveCount(2)
				.expect(css('[data-slot="resources"] li'))
				.toHaveCount(5),
		)
	})

	it("disables buying while an action awaits the room", () => {
		const actions = at(purchaseGame(), "A")

		run(actions, s => s.expect(css("#buy-development")).toHaveAttribute("aria-disabled", false))
		run({ ...actions, pending: Option.some(4) }, s =>
			s.expect(css("#buy-development")).toHaveAttribute("aria-disabled", "true"),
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
			{ ...model, connection: { kind: "connecting", epoch: 2, attempt: 1 } },
		],
		["the room is unavailable", { ...model, connection: { kind: "unavailable" } }],
		["the tab has stopped", { ...model, connection: { kind: "stopped", reason: "seat-unknown" } }],
	]

	const knight = at(developmentGame({ card: "knight", beforeRoll: false }), "A")

	it("enables buying and ending the turn while connected and idle", () => {
		run(at(purchaseGame(), "A"), s =>
			s.expect(css("#buy-development")).toHaveAttribute("aria-disabled", false),
		)
		run(knight, s =>
			s.expect(role("button", { name: "End turn" })).toHaveAttribute("aria-disabled", false),
		)
	})

	for (const [label, model] of blocked(at(purchaseGame(), "A")))
		it(`disables buying, like ending the turn, while ${label}`, () => {
			run(model, s =>
				s
					.expect(css("#buy-development"))
					.toHaveAttribute("aria-disabled", "true")
					.expect(role("button", { name: "End turn" }))
					.toHaveAttribute("aria-disabled", "true"),
			)
		})

	for (const [label, model] of blocked(knight))
		it(`leaves a card open to read while ${label}`, () => {
			run(model, s => s.expect(css("#card-knight")).toHaveAttribute("aria-disabled", false))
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
					.expect(css('[data-slot="hand"]'))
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
					.expect(css('[data-slot="hand"]'))
					.toHaveCount(1),
			)
	})

	it("lets only the roller move the robber and then choose a victim", () => {
		for (const viewer of seats) {
			run(at(robberGame(), viewer), s =>
				viewer === "A"
					? s.expect(css('button[aria-label^="Robber: "]')).toHaveCount(18)
					: s.expect(css("#board-targets button")).toHaveCount(0),
			)

			run(at(victimGame(), viewer), s =>
				viewer === "A"
					? s.expect(css("#victim-0")).toHaveText("Blue, 5 cards")
					: s.expect(css("#victim-0")).toBeAbsent(),
			)
		}
	})
})

describe("trade", () => {
	it("lets respondents accept, counter, or decline, and shows the proposer live responses and cancel", () => {
		const game = offerGame()

		run(at(game, "B"), s =>
			s
				.expect(css('[data-slot="offer-terms"]'))
				.toHaveText("You get1 brickYou give1 oreof your 1")
				.expect(css('[data-slot="trade-status"]'))
				.toHaveText("Waiting")
				.expect(css("#trade-accept"))
				.toHaveText("Accept")
				.expect(css("#trade-close-recipient"))
				.toHaveText("Decline")
				.expect(css("#trade-counter"))
				.toExist()
				.expect(css("#trade-close-proposer"))
				.toBeAbsent(),
		)

		run(at(game, "A"), s =>
			s
				.expect(css('#own-offer [data-slot="offer-terms"]'))
				.toHaveText("You get1 oreYou give1 brick")
				.expect(text("Blue is thinking"))
				.toExist()
				.expect(text("Orange is thinking"))
				.toExist()
				.expect(css('#own-offer [data-slot="trade-response"][data-answer="pending"]'))
				.toHaveCount(2)
				.expect(css('[data-slot="seat-summary"] [data-slot="trade-response"]'))
				.toBeAbsent()
				.expect(css("#own-offer #trade-close-proposer"))
				.toHaveText("Take it back")
				.expect(css("#trade-close-recipient"))
				.toBeAbsent(),
		)

		run(at(game, "C"), s =>
			s
				.expect(css("#turn-status"))
				.toHaveText("Red offers a trade")
				.expect(css('[data-slot="offer-terms"]'))
				.toHaveText(/^You get1 brickYou give1 ore/)
				.expect(css("#trade-close-recipient"))
				.toHaveText("Decline"),
		)
	})

	const slip = css('[data-slot="trade-slip"]')
	const status = css('[data-slot="trade-status"]')
	const terms = css('[data-slot="offer-terms"]')
	const wanted = css('[data-slot="resources"] [data-wanted="true"]')

	/** What seat B sees of the offer of a brick for an ore once it has answered. */
	const answeredBy = (response: Exclude<TradeResponse, { kind: "pending" }>) => {
		const game = offerGame()
		const { turn } = projectFor({ game, viewer: "B" })

		// Abort the test when the fixture's offer is not open to seat B.
		if (turn.kind !== "responding") throw new Error("Expected seat B to respond")

		const result = attemptTurn({ game, attempt: { ...turn.decline, response } })

		// Abort the test when the engine refuses the answer.
		if (result.kind !== "accepted") throw new Error(result.reason.kind)

		return at(result.game, "B")
	}

	it("lays an offer this seat can pay over its hand, and raises the cards it asks for", () => {
		run(at(offerGame(), "B"), s =>
			s
				.expect(css('#actions [data-slot="trade-slip"]'))
				.toExist()
				.expect(slip)
				.toHaveText(/^Red wants to trade/)
				.expect(css('[data-slot="missing-card"]'))
				.toBeAbsent()
				.expect(css('[data-slot="lacking"]'))
				.toBeAbsent()
				.expect(wanted)
				.toHaveCount(1)
				.expect(wanted)
				.toHaveAttribute("data-resource", "ore")
				// The clocks of this view do not run.
				.expect(css('[data-slot="offer-clock"]'))
				.toBeAbsent(),
		)
	})

	it("shows the time left on an offer while its clock runs", () => {
		run(
			seatedWith({
				...frameOf({ game: offerGame(), viewer: "B", version: 7 }),
				clocks: [
					{
						decision: "trade",
						seats: ["B", "C"],
						timer: { kind: "running", deadline: 0, left: 6_000 },
					},
				],
			}),
			s => s.expect(css('[data-slot="offer-clock"]')).toHaveCount(1),
		)
	})

	it("leaves an empty place for a card this seat lacks, says so, and offers no Accept", () => {
		const game = offerGame()

		const poor: Game = {
			...game,
			seats: Array.map(game.seats, seat =>
				seat.id === "B" ? { ...seat, hand: { ...seat.hand, ore: 0 } } : seat,
			),
		}

		run(at(poor, "B"), s =>
			s
				.expect(css('[data-slot="missing-card"]'))
				.toHaveCount(1)
				.expect(css('[data-slot="lacking"]'))
				.toHaveText("You have no ore to give.")
				.expect(css("#trade-accept"))
				.toBeAbsent()
				.expect(css("#trade-counter"))
				.toExist()
				.expect(css("#trade-close-recipient"))
				.toExist()
				.expect(wanted)
				.toHaveCount(0),
		)
	})

	const wool = { lumber: 0, wool: 1, grain: 0, brick: 0, ore: 0 }
	const brick = { lumber: 0, wool: 0, grain: 0, brick: 1, ore: 0 }

	for (const [response, words, left] of [
		[
			{ kind: "accepted" },
			"You accepted. Red has the last word.",
			["trade-counter", "trade-close-recipient"],
		],
		[{ kind: "declined" }, "You declined", ["trade-accept", "trade-counter"]],
		[
			{ kind: "countered", terms: { give: brick, receive: wool } },
			"You countered: you get 1 brick, you give 1 wool",
			["trade-accept", "trade-counter", "trade-close-recipient"],
		],
	] as const)
		it(`puts the mat away once this seat ${response.kind}, and keeps the answers still open`, () => {
			run(answeredBy(response), s =>
				Array.reduce(
					left,
					s
						.expect(status)
						.toHaveText(words)
						.expect(terms)
						.toBeAbsent()
						.expect(wanted)
						.toHaveCount(0)
						.expect(css('[data-slot="trade-slip"] button'))
						.toHaveCount(left.length),
					(s, id) => s.expect(css(`#${id}`)).toExist(),
				),
			)
		})

	const sends = (seats: ReadonlyArray<SeatId>, blocked: boolean) => (s: Tab) =>
		s
			.expectHas(SendFrame.make({ message: { kind: "block-trades", id: 1, seats, blocked } }))
			.resolve(SendFrame, Message.SentFrame({ id: 1 }))

	/** Seat B's page while it blocks `blocked`. */
	const blocking = (game: Game, blocked: ReadonlyArray<SeatId>) =>
		seatedWith({ ...frameOf({ game, viewer: "B", version: 7 }), blocked })

	it("blocks one player from their place, and everyone from your own, with one press each", () => {
		run(blocking(purchaseGame(), []), s =>
			s
				.expect(css("#block-B"))
				.toBeAbsent()
				.expect(css("#block-C"))
				.toHaveAttribute("aria-label", "Block Orange's trades")
				.click(css("#block-A"))
				.pipe(sends(["A"], true)),
		)

		// The rest are blocked too, not the one let through.
		run(blocking(purchaseGame(), ["A"]), s =>
			s
				.expect(css("#block-C"))
				.toHaveAttribute("aria-label", "Block Orange's trades")
				.expect(css("#seat-B #block-all"))
				.toHaveText("Block all trades")
				.click(css("#block-all"))
				.pipe(sends(["A", "C"], true)),
		)

		run(blocking(purchaseGame(), ["A"]), s =>
			s
				.expect(css("#block-A"))
				.toHaveAttribute("aria-label", "Unblock Red's trades")
				.click(css("#block-A"))
				.pipe(sends(["A"], false)),
		)

		run(blocking(purchaseGame(), ["A", "C"]), s =>
			s
				.expect(css("#block-all"))
				.toHaveText("Unblock all trades")
				.click(css("#block-all"))
				.pipe(sends(["A", "C"], false)),
		)
	})

	it("blocks from the offer itself, while it waits for an answer", () => {
		for (const [id, words, seats] of [
			["offer-block", "Block Red", ["A"]],
			["offer-block-all", "Block everyone", ["A", "C"]],
		] as const)
			run(at(offerGame(), "B"), s =>
				s
					.expect(css(`#${id}`))
					.toHaveText(words)
					.click(css(`#${id}`))
					.pipe(sends(seats, true), focusing(ActionPanel)),
			)

		run(answeredBy({ kind: "declined" }), s => s.expect(css("#offer-block")).toBeAbsent())
	})

	it("has nothing to block before play and after it", () => {
		const setup = createSetup({ board, seatCount: 3, generation: 0 })

		const placing = seatedWith({
			...frameOf({ game: rollGame, viewer: "B", version: 7 }),
			stage: { kind: "setup", viewer: "B", board, view: projectPlacement({ setup, viewer: "B" }) },
		})

		for (const model of [placing, at(victoryGame(), "B")])
			run(model, s => s.expect(css("#block-A")).toBeAbsent().expect(css("#block-all")).toBeAbsent())
	})

	it("keeps every fixture view to its own seat", () => {
		for (const game of [discardGame(), robberGame(), victimGame(), offerGame()])
			for (const viewer of seats) assert(projectFor({ game, viewer }).own.id).toBe(viewer)
	})
})
