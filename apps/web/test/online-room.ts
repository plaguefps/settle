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
	type TurnAttempt,
	type TurnResult,
} from "@settle/game-engine"
import {
	ClientMessage,
	type LastAction,
	type RoomView,
	type ServerMessage,
	type View,
} from "@settle/protocol"
import { Array, Option, Result, Schema } from "effect"
import { Command, type SceneSimulation } from "foldkit/scene"
import { Message } from "../src/message"
import { AwaitReply, FocusOnline, SendFrame, updateOnline, type OnlineModel } from "../src/online"
import { seatedWith } from "./online-fixture"

export type Table =
	| { readonly kind: "placing"; readonly setup: Setup }
	| { readonly kind: "playing"; readonly game: Game }

type Return = ReturnType<typeof updateOnline>

const isSend = Schema.is(Schema.Struct({ message: ClientMessage }))

const viewOf = (table: Table, viewer: SeatId, action: Option.Option<LastAction>): RoomView =>
	table.kind === "placing"
		? {
				kind: "placing",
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

/**
 * A stand-in for the `GameRoom` behind one or more seats' tabs. It applies what
 * a tab sends with the engine, refuses an attempt naming another seat than the
 * sender's as `wrong-seat`, resolves draws from the dice it was handed, and
 * answers the sender with its own seat's next view and `accepted`, or with a
 * rejection. As on a real socket, views the room pushed to the sender's seat
 * since the view its tab holds arrive before that answer. Other tabs read the
 * room through {@link FakeRoom.tab}, {@link FakeRoom.frame}, or, for the seats
 * it watches, {@link FakeRoom.watched}.
 */
export type FakeRoom = {
	/** The update a scene or story runs: `updateOnline`, with the room answering each sent frame. */
	readonly update: (model: OnlineModel, message: Message) => Return
	/** A connected tab for `viewer` holding the room's current view. */
	readonly tab: (viewer: SeatId) => OnlineModel
	/** The view the room last pushed to `viewer`'s socket. */
	readonly frame: (viewer: SeatId) => View
	/** Another seat's socket sends `attempt`; the room applies it and pushes its views. */
	readonly act: (seat: SeatId, attempt: TurnAttempt) => void
	readonly table: () => Table
	/** A watched seat's tab after every view the room pushed to it, with the Commands those views produced. */
	readonly watched: (viewer: SeatId) => Return
}

/** A room whose tests never roll. */
export const fakeRoom = (table: Table) => rollingRoom({ table, dice: [], watching: [] })

/**
 * A room that resolves each roll with the next of `dice`, in order. Each seat in
 * `watching` has a tab of its own, apart from the tabs a test drives, that
 * receives every view the room pushes, as the room broadcasts to every socket.
 */
export const rollingRoom = ({
	table: initial,
	dice,
	watching,
}: {
	readonly table: Table
	readonly dice: ReadonlyArray<Dice>
	readonly watching: ReadonlyArray<SeatId>
}): FakeRoom => {
	let table = initial
	let version = 7
	let rolls = dice
	let action = Option.none<LastAction>()
	const sent = new Map<number, ClientMessage>()

	/** Every state the room has held since the tests' first view, by version. */
	const history: Array<{ version: number; table: Table; action: Option.Option<LastAction> }> = [
		{ version, table, action },
	]

	const frameFor = (viewer: SeatId): View => ({
		kind: "view",
		version,
		view: viewOf(table, viewer, action),
	})

	/** The views pushed to `viewer`'s socket after `held`, in order. */
	const pushedSince = (viewer: SeatId, held: number): ReadonlyArray<View> =>
		Array.map(
			Array.filter(history, entry => entry.version > held),
			(entry): View => ({
				kind: "view",
				version: entry.version,
				view: viewOf(entry.table, viewer, entry.action),
			}),
		)

	const watched = new Map<SeatId, Return>(
		Array.map(watching, seat => [seat, { model: seatedWith(frameFor(seat)) }] as const),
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
		const reject = (reason: Extract<ServerMessage, { kind: "rejected" }>["reason"]) =>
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

	const receive = (from: Return, frames: ReadonlyArray<ServerMessage>): Return =>
		Array.reduce(frames, from, (current, frame) => {
			const next = updateOnline(
				current.model,
				Message.ReceivedFrame({ epoch: current.model.epoch, message: frame }),
			)

			return {
				model: next.model,
				commands: [...(current.commands ?? []), ...(next.commands ?? [])],
			}
		})

	const commit = (next: Table, frame: ClientMessage, seat: SeatId) => {
		table = next
		version += 1
		action =
			frame.kind === "submit" && !("placement" in frame.attempt)
				? Option.some({ seat, kind: frame.attempt.kind })
				: Option.none()
		history.push({ version, table, action })

		for (const [watcher, tab] of watched) watched.set(watcher, receive(tab, [frameFor(watcher)]))
	}

	const update = (model: OnlineModel, message: Message): Return => {
		const result = updateOnline(model, message)

		for (const command of result.commands ?? [])
			if (command.name === SendFrame.name && isSend(command.args))
				sent.set(command.args.message.id, command.args.message)

		if (message._tag !== "SentFrame") return result

		// The scene resolved a send this room never saw leave the tab.
		const frame = Option.getOrThrowWith(
			Option.fromNullishOr(sent.get(message.id)),
			() => new Error(`No frame ${message.id} was sent`),
		)

		sent.delete(message.id)

		const viewer = Option.getOrThrow(result.model.seat)

		const caught = receive(
			result,
			pushedSince(
				viewer,
				Option.match(result.model.held, { onNone: () => 0, onSome: held => held.version }),
			),
		)

		return Result.match(apply(frame, viewer), {
			onFailure: rejection => receive(caught, [rejection]),
			onSuccess: next => {
				commit(next, frame, viewer)

				return receive(caught, [frameFor(viewer), { kind: "accepted", id: frame.id }])
			},
		})
	}

	return {
		update,
		tab: viewer => seatedWith(frameFor(viewer)),
		frame: frameFor,
		act: (seat, attempt) => {
			const frame: ClientMessage = { kind: "submit", id: 0, attempt }

			// A test acts only through attempts the room accepts.
			commit(Result.getOrThrow(apply(frame, seat)), frame, seat)
		},
		table: () => table,
		// A test watches every seat it reads this way.
		watched: viewer => Option.getOrThrow(Option.fromNullishOr(watched.get(viewer))),
	}
}

const answered =
	(id: number) =>
	<Model, Msg, Out>(simulation: SceneSimulation<Model, Msg, Out>) =>
		Command.resolve(
			AwaitReply,
			Message.TimedOutReply({ id }),
		)(Command.resolve(SendFrame, Message.SentFrame({ id }))(simulation))

/**
 * The room hears frame `id` and accepts it before the tab's reply timer fires;
 * the timer that fires afterwards is ignored. The accepted view moves focus,
 * which the step resolves.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- A Foldkit scene step takes only the simulation.
export const roomAnswers =
	(id: number) =>
	<Model, Msg, Out>(simulation: SceneSimulation<Model, Msg, Out>) =>
		Command.resolve(FocusOnline, Message.CompletedPlacementFocus())(answered(id)(simulation))

/** As {@link roomAnswers}, requiring the accepted view to focus `selector`. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- A Foldkit scene step takes only the simulation.
export const roomAnswersFocusing =
	(id: number, selector: string) =>
	<Model, Msg, Out>(simulation: SceneSimulation<Model, Msg, Out>) =>
		Command.resolve(
			FocusOnline({ selector }),
			Message.CompletedPlacementFocus(),
		)(answered(id)(simulation))
