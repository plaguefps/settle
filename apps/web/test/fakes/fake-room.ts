import type { Steps } from "effect/ui/testing"
import {
	attemptPlacement,
	attemptTurn,
	projectDraw,
	projectFor,
	projectPlacement,
	projectSetup,
	resolveDevelopmentDeck,
	resolveRoll,
	resolveTheft,
	standardDeck,
	startGame,
	TheftIndex,
	type Dice,
	type Game,
	type SeatId,
	type Setup,
	type TurnResult,
} from "@settle/game-engine"
import {
	standardColors,
	ClientMessage,
	type LastAction,
	type RoomSnapshot,
	type RoomStage,
	type ServerMessage,
	standardSettings,
} from "@settle/protocol"
import { Array, Option, Predicate, Result, Schema, String as Str } from "effect"
import { Component, Renderer } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { ShowNews } from "../../src/app/events/news"
import { Message } from "../../src/app/message"
import { AwaitReply, SendFrame, type AppModel } from "../../src/app/root"
import { PlaySounds, StopSound } from "../../src/audio/player"
import { noCards } from "../../src/lib/cards"
import { seatedWith } from "../fixtures/room-fixture"
import { fold, type Issued } from "../harness/fold"
import { landCards, refOf, type Tab } from "../harness/scene"

export type Table =
	| { readonly kind: "placing"; readonly setup: Setup }
	| { readonly kind: "playing"; readonly game: Game }

/** A tab's Model with the Commands that led to it. */
type Return = { readonly model: AppModel; readonly commands: ReadonlyArray<Issued> }

const isSend = Schema.is(Schema.Struct({ message: ClientMessage }))

const stageOf = (table: Table, viewer: SeatId, action: Option.Option<LastAction>): RoomStage =>
	table.kind === "placing"
		? {
				kind: "setup",
				viewer,
				board: table.setup.board,
				view: projectPlacement({ setup: table.setup, viewer }),
			}
		: {
				kind: "playing",
				viewer,
				board: table.game.board,
				view: projectFor({ game: table.game, viewer }),
				action,
			}

/** Only a scene draws the cards in the air, and holds them until a step lands them. */
const isTab = (s: Steps.Steps.Any | Tab): s is Tab => Predicate.hasProperty(s, "mounted")

/** A step a story or scene pipes through, keeping the caller's cursor type. */
type Step = <S extends Steps.Steps.Any>(s: S) => S

const isFocus = Schema.is(Schema.Struct({ ref: Schema.toType(Renderer.Ref) }))

/** A ref, compared by key as the runtime does: each `at` call makes a new ref. */
export type FocusTarget = { readonly key: string }

type IssuedCommand = { readonly name: string; readonly args: unknown }

/** The ref an issued Command focuses, if it is one. */
export const focusOf = ({ name, args }: IssuedCommand) =>
	name === HtmlCommand.Focus.name && isFocus(args) ? Option.some(args.ref.key) : Option.none()

/** Settles the pending focus Command, which must target `ref`, and requires the view to show it. */
export const focusing =
	(ref: FocusTarget) =>
	(s: Tab): Tab => {
		// A step that expects a focus the update never issued, or issued for another ref, fails here.
		const pending = Array.flatMap(s.pending, ({ command }) => command.pipe(focusOf, Option.toArray))

		if (pending.length !== 1 || !Array.contains(pending, ref.key))
			throw new Error(`Nothing focuses ${ref.key}; pending focus: ${Array.join(pending, ", ")}`)

		return s.resolve(HtmlCommand.Focus, { found: true }).expect(refOf(ref)).toExist()
	}

/** The room's answers to one seat's tab, which a scene cannot ask for its seat. */
export type SeatRoom = {
	/**
	 * The room hears frame `id` and answers it over the tab's socket before the
	 * tab's reply timer fires; the timer that fires afterwards is ignored.
	 */
	readonly answered: (id: number) => Step
	/** As {@link SeatRoom.answered}, with the accepted view's focus settled. */
	readonly answers: (id: number) => Step
	/** As {@link SeatRoom.answers}, requiring the accepted view to focus `ref`. */
	readonly answersFocusing: (id: number, ref: FocusTarget) => (s: Tab) => Tab
}

/**
 * A stand-in for the `GameRoom` behind one or more seats' tabs. It applies what
 * a tab sends with the engine, refuses an attempt naming another seat than the
 * sender's as `wrong-seat`, resolves draws from the dice it was handed, and
 * answers the sender with its own seat's next view and `accepted`, or with a
 * rejection. Other tabs read the room through {@link FakeRoom.tab}, or, for the
 * seats it watches, through {@link FakeRoom.watched}.
 */
export type FakeRoom = {
	/** The room as one seat's connected tab talks to it. */
	readonly as: (viewer: SeatId) => SeatRoom
	/** A connected tab for `viewer` holding the room's current view. */
	readonly tab: (viewer: SeatId) => AppModel
	readonly table: () => Table
	/** A watched seat's tab after every view the room pushed to it, with the Commands those views produced. */
	readonly watched: (viewer: SeatId) => Return
}

/** A room whose tests never roll. */
export const fakeRoom = (table: Table) => rollingRoom({ table, dice: [], watching: [] })

type RollingRoomInput = {
	readonly table: Table
	readonly dice: ReadonlyArray<Dice>
	readonly watching: ReadonlyArray<SeatId>
}

type WatchedTab = { readonly start: AppModel; frames: Array<RoomSnapshot> }

type RejectionReason = Extract<ServerMessage, { kind: "rejected" }>["reason"]

/**
 * A room that resolves each roll with the next of `dice`, in order. Each seat in
 * `watching` has a tab of its own, apart from the tabs a test drives, that
 * receives every view the room pushes, as the room broadcasts to every socket.
 */
export const rollingRoom = ({ table: initial, dice, watching }: RollingRoomInput): FakeRoom => {
	let table = initial
	let version = 7
	let rolls = dice
	let action = Option.none<LastAction>()

	const frameFor = (viewer: SeatId): RoomSnapshot => ({
		kind: "snapshot",
		clocks: [],
		absent: [],
		bots: [],
		profiles: [],
		colors: standardColors,
		settings: standardSettings,
		blocked: [],
		version,
		stage: stageOf(table, viewer, action),
	})

	// Each watched seat's tab, as the room found it, and every snapshot pushed to it since.
	const watched = new Map<SeatId, WatchedTab>(
		Array.map(watching, seat => [seat, { start: seatedWith(frameFor(seat)), frames: [] }] as const),
	)

	const settle = (game: Game): Game => {
		const draw = projectDraw({ game })

		if (Option.isNone(draw)) return game
		let result: TurnResult

		switch (draw.value.kind) {
			case "deck-pending":
				result = resolveDevelopmentDeck({ game, request: draw.value.request, deck: standardDeck() })
				break
			case "roll-pending": {
				// A test that rolls must hand the room its dice.
				const next = Option.getOrThrowWith(Array.head(rolls), () => new Error("No dice left"))

				rolls = Array.drop(rolls, 1)
				result = resolveRoll({ game, request: draw.value.request, dice: next })
				break
			}

			case "theft-pending":
				result = resolveTheft({ game, request: draw.value.request, cardIndex: TheftIndex.make(0) })
				break
			default:
				throw new Error(`The fake room cannot resolve ${draw.value.kind}`)
		}

		// A draw built from its own pending request always completes.
		if (result.kind === "rejected") throw new Error(result.reason.kind)

		return settle(result.game)
	}

	const apply = (message: ClientMessage, seat: SeatId): Result.Result<Table, ServerMessage> => {
		const reject = (reason: RejectionReason) =>
			Result.fail<ServerMessage>({ kind: "rejected", id: Option.some(message.id), reason })

		if (message.kind !== "submit") return reject({ kind: "wrong-phase" })
		const { attempt } = message

		if ("placement" in attempt) {
			if (attempt.seat !== seat) return reject({ kind: "wrong-seat" })

			if (table.kind !== "placing") return reject({ kind: "wrong-phase" })
			const placed = attemptPlacement({ setup: table.setup, attempt })

			if (placed.kind === "rejected") return reject({ kind: "setup", reason: placed.reason })

			if (projectSetup(placed.setup).progress.kind !== "complete")
				return Result.succeed({ kind: "placing", setup: placed.setup })

			return Result.match(startGame({ setup: placed.setup }), {
				onFailure: () => reject({ kind: "wrong-phase" }),
				onSuccess: game => Result.succeed({ kind: "playing", game: settle(game) }),
			})
		}

		if (attempt.expected.seat !== seat) return reject({ kind: "wrong-seat" })

		if (table.kind !== "playing") return reject({ kind: "wrong-phase" })
		const result = attemptTurn({ game: table.game, attempt })

		if (result.kind === "rejected") return reject({ kind: "turn", reason: result.reason })

		return Result.succeed({ kind: "playing", game: settle(result.game) })
	}

	/** The tab's socket delivers `frames`, as the room sent them. */
	const deliver = <S extends Steps.Steps.Any>(
		s: S,
		epoch: number,
		frames: ReadonlyArray<ServerMessage>,
	): S => {
		// The tab must hold an open socket for the room to answer on.
		const socket = Option.getOrThrow(
			Array.findFirst(s.current.subscriptions(), key => Str.startsWith("roomSocket")(key)),
		)

		for (const frame of frames) {
			s.subscription(socket, Message.ReceivedFrame({ epoch, message: frame }))

			for (const { command } of s.pending) {
				if (command.name === StopSound.key) s.resolve(StopSound, Component.noop)

				if (command.name === PlaySounds.key) s.resolve(PlaySounds, Component.noop)

				if (command.name === ShowNews.key) s.resolve(ShowNews, Component.noop)
			}

			if (isTab(s)) landCards(s)
		}

		return s
	}

	const answered =
		(viewer: SeatId, id: number) =>
		<S extends Steps.Steps.Any>(s: S): S => {
			// A test that answers a frame the tab never sent fails here.
			const frame = Option.getOrThrowWith(
				Array.findFirst(s.pending, ({ command }) =>
					command.name === SendFrame.key && isSend(command.args) && command.args.message.id === id
						? Option.some(command.args.message)
						: Option.none(),
				),
				() => new Error(`No frame ${id} was sent`),
			)

			const timer = AwaitReply.make({ id })

			s.resolve(SendFrame, Message.SentFrame({ id })).keepPending(timer)

			const frames = Result.match(apply(frame, viewer), {
				onFailure: (rejection): ReadonlyArray<ServerMessage> => [rejection],
				onSuccess: (next): ReadonlyArray<ServerMessage> => {
					table = next
					version += 1
					action =
						frame.kind === "submit" && !("placement" in frame.attempt)
							? Option.some({
									seat: viewer,
									kind: frame.attempt.kind,
									auto: false,
									partner:
										frame.attempt.kind === "confirm-trade"
											? Option.some(frame.attempt.partner)
											: Option.none(),
									resource:
										frame.attempt.kind === "play-monopoly"
											? Option.some(frame.attempt.resource)
											: Option.none(),
									exchange:
										frame.attempt.kind === "maritime"
											? Option.some(frame.attempt.terms)
											: frame.attempt.kind === "discard"
												? Option.some({ give: frame.attempt.cards, receive: noCards })
												: frame.attempt.kind === "play-year-of-plenty"
													? Option.some({ give: noCards, receive: frame.attempt.cards })
													: Option.none(),
								})
							: Option.none()

					for (const [seat, tab] of watched) tab.frames.push(frameFor(seat))

					return [frameFor(viewer), { kind: "accepted", id: frame.id }]
				},
			})

			return deliver(s, seatedWith(frameFor(viewer)).epoch, frames).resolve(
				timer,
				Message.TimedOutReply({ id }),
			)
		}

	return {
		as: viewer => ({
			answered: id => answered(viewer, id),
			answers: id => s => answered(viewer, id)(s).resolve(HtmlCommand.Focus, { found: true }),
			answersFocusing: (id, ref) => s => answered(viewer, id)(s).pipe(focusing(ref)),
		}),
		tab: viewer => seatedWith(frameFor(viewer)),
		table: () => table,
		// A test watches every seat it reads this way.
		watched: viewer => {
			const tab = Option.getOrThrow(Option.fromNullishOr(watched.get(viewer)))

			const { model, commands } = fold(
				tab.start,
				Array.map(tab.frames, frame =>
					Message.ReceivedFrame({ epoch: tab.start.epoch, message: frame }),
				),
			)

			// Read once every card has landed.
			return { model: { ...model, flights: [] }, commands }
		},
	}
}
