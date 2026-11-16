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
import { ClientMessage, type RoomView, type ServerMessage, type View } from "@settle/protocol"
import { Array, Option, Result, Schema } from "effect"
import { Command, type SceneSimulation } from "foldkit/scene"
import { Message } from "../src/main"
import { AwaitReply, FocusOnline, SendFrame, updateOnline, type OnlineModel } from "../src/online"
import { seatedWith } from "./online-fixture"

export type Table =
	| { readonly kind: "placing"; readonly setup: Setup }
	| { readonly kind: "playing"; readonly game: Game }

type Return = ReturnType<typeof updateOnline>

const isClientMessage = Schema.is(ClientMessage)

const viewOf = (table: Table, viewer: SeatId): RoomView =>
	table.kind === "placing"
		? {
				kind: "placing",
				viewer,
				board: table.setup.board,
				view: projectPlacement({ setup: table.setup, viewer }),
			}
		: { kind: "playing", viewer, board: table.game.board, view: projectFor({ game: table.game, viewer }) }

/**
 * A stand-in for the `GameRoom` behind one or more seats' tabs. It applies what
 * a tab sends with the engine, resolves draws from the dice it was handed, and
 * answers the sender with its own seat's next view and `accepted`, or with a
 * rejection. Only the sender's view is sent; other tabs read the room through
 * {@link FakeRoom.tab}.
 */
export type FakeRoom = {
	/** The update a scene or story runs: `updateOnline`, with the room answering each sent frame. */
	readonly update: (model: OnlineModel, message: Message) => Return
	/** A connected tab for `viewer` holding the room's current view. */
	readonly tab: (viewer: SeatId) => OnlineModel
	readonly table: () => Table
}

export const fakeRoom = ({
	table: initial,
	dice = [],
	version: start = 7,
}: {
	readonly table: Table
	readonly dice?: ReadonlyArray<Dice>
	readonly version?: number
}): FakeRoom => {
	let table = initial
	let version = start
	let rolls = dice
	const sent = new Map<number, ClientMessage>()

	const frameFor = (viewer: SeatId): View => ({ kind: "view", version, view: viewOf(table, viewer) })

	const settle = (game: Game): Game => {
		const draw = projectDraw({ game })

		if (Option.isNone(draw)) return game
		let result: TurnResult

		switch (draw.value.kind) {
			case "deck-pending":
				result = resolveDevelopmentDeck({ game, request: draw.value.request, deck: standardDeck() })
				break
			case "roll-pending": {
				const [next, ...rest] = rolls

				// A test that rolls must hand the room its dice.
				if (next === undefined) throw new Error("The fake room has no dice left")
				rolls = rest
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

	const apply = (message: ClientMessage): Result.Result<Table, ServerMessage> => {
		const reject = (reason: Extract<ServerMessage, { kind: "rejected" }>["reason"]) =>
			Result.fail<ServerMessage>({ kind: "rejected", id: Option.some(message.id), reason })

		if (message.kind !== "submit") return reject({ kind: "wrong-phase" })
		const { attempt } = message

		if ("placement" in attempt) {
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

	const update = (model: OnlineModel, message: Message): Return => {
		const result = updateOnline(model, message)

		for (const command of result.commands ?? [])
			if (command.name === SendFrame.name && isClientMessage(command.args.message))
				sent.set(command.args.message.id, command.args.message)

		if (message._tag !== "SentFrame") return result
		const frame = sent.get(message.id)

		// The scene resolved a send this room never saw leave the tab.
		if (frame === undefined) throw new Error(`No frame ${message.id} was sent`)
		sent.delete(message.id)

		const viewer = Option.getOrThrow(result.model.seat)

		return Result.match(apply(frame), {
			onFailure: rejection => receive(result, [rejection]),
			onSuccess: next => {
				table = next
				version += 1

				return receive(result, [frameFor(viewer), { kind: "accepted", id: frame.id }])
			},
		})
	}

	return { update, tab: viewer => seatedWith(frameFor(viewer)), table: () => table }
}

/**
 * The room hears frame `id` and answers before the tab's reply timer fires;
 * the timer that fires afterwards is ignored. An accepted action also moves
 * focus, which the step resolves.
 */
export const roomAnswers =
	(id: number, { accepted = true }: { readonly accepted?: boolean } = {}) =>
	<Model, Msg, Out>(simulation: SceneSimulation<Model, Msg, Out>) => {
		const answered = Command.resolve(AwaitReply, Message.TimedOutReply({ id }))(
			Command.resolve(SendFrame, Message.SentFrame({ id }))(simulation),
		)

		return accepted
			? Command.resolve(FocusOnline, Message.CompletedPlacementFocus())(answered)
			: answered
	}
