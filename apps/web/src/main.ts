import {
	SeatCount,
	Setup,
	SetupGeneration,
	Game,
	TurnAttempt,
	Dice,
	RollRequest,
	attemptPlacement,
	createSetup,
	projectSetup,
	startGame,
	attemptTurn,
	resolveRoll,
	failRoll,
} from "@settle/game-engine"
import { Board, Seed, createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Random, Result, Schema } from "effect"
import { Command, type Runtime, type Update } from "foldkit"
import * as Dom from "foldkit/dom"
import { defineMessageUnion } from "foldkit/message"
import { BoardAnimation, BoardAnimationFinished, BoardAttempt } from "./board-renderer"

export const Session = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("placing"), setup: Setup }),
	Schema.Struct({ kind: Schema.Literal("playing"), game: Game }),
])

export type Session = typeof Session.Type

export const current = (session: Session) =>
	session.kind === "placing" ? session.setup : session.game

export const BoardRequest = Schema.Struct({ generation: SetupGeneration, seed: Seed })

export type BoardRequest = typeof BoardRequest.Type

export const Model = Schema.Struct({
	session: Session,
	pendingBoard: Schema.Option(BoardRequest),
	animationRequests: Schema.Array(BoardAnimation),
	placementError: Schema.Option(Schema.String),
	selectedAttempt: Schema.Option(BoardAttempt),
	buildKind: Schema.Literals(["road", "settlement", "city"]),
	log: Schema.Array(Schema.String),
	isTopologyVisible: Schema.Boolean,
	renderError: Schema.Option(Schema.String),
})

export type Model = typeof Model.Type

export const Message = defineMessageUnion({
	ClickedNewBoard: {},
	ClickedRestart: {},
	SelectedSeatCount: { seatCount: SeatCount },
	SelectedTarget: { attempt: Schema.Option(BoardAttempt) },
	SelectedBuildKind: { kind: Model.fields.buildKind },
	CompletedPlacementFocus: {},
	AttemptedPlacement: { attempt: BoardAttempt },
	AttemptedTurn: { attempt: TurnAttempt },
	CompletedRoll: { request: RollRequest, dice: Dice },
	FailedRoll: { request: RollRequest },
	CompletedGenerateBoard: { request: BoardRequest, board: Board },
	FailedGenerateBoard: { request: BoardRequest },
	ToggledTopology: { isChecked: Schema.Boolean },
	FailedBoardRendering: { message: Schema.String },
	FinishedBoardAnimation: BoardAnimationFinished.fields,
})

export type Message = typeof Message.Type

export const GenerateBoard = Command.define("GenerateBoard", {
	interrupt: true,
	args: { request: BoardRequest },
	messages: [Message.CompletedGenerateBoard, Message.FailedGenerateBoard],
	execute: ({ request }) =>
		createBaseBoard({ seed: request.seed }).pipe(
			Effect.map(board => Message.CompletedGenerateBoard({ request, board })),
			Effect.catchCause(() => Effect.succeed(Message.FailedGenerateBoard({ request }))),
		),
})

export const RollDice = Command.define("RollDice", {
	interrupt: true,
	args: { request: RollRequest },
	messages: [Message.CompletedRoll, Message.FailedRoll],
	execute: ({ request }) =>
		Effect.gen(function* () {
			const first = yield* Random.nextIntBetween(1, 6)
			const second = yield* Random.nextIntBetween(1, 6)
			const dice = yield* Schema.decodeUnknownEffect(Dice)([first, second])

			return Message.CompletedRoll({ request, dice })
		}).pipe(Effect.catchCause(() => Effect.succeed(Message.FailedRoll({ request })))),
})

export const FocusPlacement = Command.define("FocusPlacement", {
	args: { selector: Schema.String },
	messages: [Message.CompletedPlacementFocus],
	execute: ({ selector }) =>
		Dom.focus(selector, { preventScroll: true }).pipe(
			Effect.ignore,
			Effect.as(Message.CompletedPlacementFocus()),
		),
})

export const init: Runtime.ApplicationInit<Model, Message, Board> = board => ({
	model: {
		session: { kind: "placing", setup: createSetup({ board, seatCount: 3, generation: 0 }) },
		pendingBoard: Option.none(),
		animationRequests: [],
		placementError: Option.none(),
		selectedAttempt: Option.none(),
		buildKind: "road",
		log: [],
		isTopologyVisible: false,
		renderError: Option.none(),
	},
})

const error = (model: Model, text: string) => ({
	model: { ...model, placementError: Option.some(text) },
})

const append = (model: Model, text: string) => [...model.log, text].slice(-10)

const accepted = (model: Model, session: Session, text: string): Update.Return<Model, Message> => ({
	model: {
		...model,
		session,
		selectedAttempt: Option.none(),
		placementError: Option.none(),
		log: append(model, text),
	},
	commands: [
		FocusPlacement({
			selector:
				session.kind === "placing"
					? "#placement-target"
					: session.game.phase.kind === "awaiting-roll"
						? "#roll"
						: "#turn-status",
		}),
	],
})

const reset = (model: Model, seatCount: SeatCount): Model => {
	const state = current(model.session)

	if (state.generation === Number.MAX_SAFE_INTEGER)
		return {
			...model,
			placementError: Option.some("Session generation exhausted. Reload to restart."),
		}

	return {
		...model,
		session: {
			kind: "placing",
			setup: createSetup({ board: state.board, seatCount, generation: state.generation + 1 }),
		},
		pendingBoard: Option.none(),
		selectedAttempt: Option.none(),
		animationRequests: [],
		log: [],
		placementError: Option.none(),
	}
}

const requestsEqual = Schema.toEquivalence(BoardRequest)

const pendingMatches = (model: Model, request: BoardRequest) =>
	Option.isSome(model.pendingBoard) && requestsEqual(model.pendingBoard.value, request)

const turn = (model: Model, attempt: TurnAttempt): Update.Return<Model, Message> => {
	if (Option.isSome(model.pendingBoard))
		return error(model, "Board generation is pending. Wait or restart.")

	if (model.session.kind !== "playing") return error(model, "Finish initial placement first.")
	const result = attemptTurn({ game: model.session.game, attempt })

	if (result.kind === "rejected")
		return error(model, `Action rejected: ${result.reason.kind}. Choose a current legal action.`)

	if (result.game.phase.kind === "roll-pending")
		return {
			model: {
				...model,
				session: { kind: "playing", game: result.game },
				selectedAttempt: Option.none(),
				placementError: Option.none(),
			},
			commands: [RollDice({ request: result.game.phase.request })],
		}

	return accepted(
		model,
		{ kind: "playing", game: result.game },
		attempt.kind === "build"
			? `Seat ${attempt.expected.seat} bought ${attempt.target.kind}. Payment returned to bank.`
			: `Seat ${attempt.expected.seat} ended turn.`,
	)
}

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const update = (model: Model, message: Message) =>
	Message.match<Update.Return<Model, Message>>(message, {
		ClickedRestart: () => ({ model: reset(model, current(model.session).seatCount) }),
		SelectedSeatCount: ({ seatCount }) => ({ model: reset(model, seatCount) }),
		ClickedNewBoard: () => {
			const state = current(model.session)

			if (state.generation === Number.MAX_SAFE_INTEGER)
				return error(model, "Session generation exhausted. Reload to restart.")

			const seed =
				(Option.match(model.pendingBoard, {
					onNone: () => state.board.seed,
					onSome: request => request.seed,
				}) +
					1) %
				0x100000000

			const next = reset(model, state.seatCount)
			const request = BoardRequest.make({ generation: current(next.session).generation, seed })

			return {
				model: { ...next, pendingBoard: Option.some(request) },
				commands: [GenerateBoard({ request })],
			}
		},
		CompletedGenerateBoard: ({ request, board }) =>
			!pendingMatches(model, request)
				? { model }
				: {
						model: {
							...model,
							pendingBoard: Option.none(),
							session: {
								kind: "placing",
								setup: createSetup({
									board,
									seatCount: current(model.session).seatCount,
									generation: request.generation,
								}),
							},
						},
					},
		FailedGenerateBoard: ({ request }) =>
			!pendingMatches(model, request)
				? { model }
				: error(
						{ ...model, pendingBoard: Option.none() },
						"Board generation failed. Try New board again.",
					),
		SelectedTarget: ({ attempt }) => ({ model: { ...model, selectedAttempt: attempt } }),
		SelectedBuildKind: ({ kind }) => ({
			model: { ...model, buildKind: kind, selectedAttempt: Option.none() },
		}),
		AttemptedPlacement: ({ attempt }) => {
			if (Option.isSome(model.pendingBoard))
				return error(model, "Board generation is pending. Wait or restart.")

			if (attempt.kind === "build") return turn(model, attempt.attempt)

			if (model.session.kind !== "placing")
				return error(model, "Initial placement has ended. Choose a current turn action.")
			const result = attemptPlacement({ setup: model.session.setup, attempt: attempt.attempt })

			if (result.kind === "rejected")
				return error(
					model,
					`Placement rejected: ${result.reason.kind}. Choose a current marked target.`,
				)

			if (projectSetup(result.setup).progress.kind === "complete")
				return accepted(
					model,
					{ kind: "playing", game: Result.getOrThrow(startGame({ setup: result.setup })) },
					"Initial placement complete. Seat A rolls first.",
				)

			return accepted(
				model,
				{ kind: "placing", setup: result.setup },
				`Seat ${attempt.attempt.seat} placed ${attempt.attempt.placement.kind}.`,
			)
		},
		AttemptedTurn: ({ attempt }) => turn(model, attempt),
		CompletedRoll: ({ request, dice }) => {
			if (model.session.kind !== "playing" || Option.isSome(model.pendingBoard)) return { model }
			const result = resolveRoll({ game: model.session.game, request, dice })

			if (result.kind === "rejected") return { model }

			return accepted(
				model,
				{ kind: "playing", game: result.game },
				`Seat ${request.expected.seat} rolled ${dice[0]} + ${dice[1]} = ${dice[0] + dice[1]}. ${dice[0] + dice[1] === 7 ? "No resources. Discard and robber resolution arrive in milestone three." : "Production applied to hands and bank."}`,
			)
		},
		FailedRoll: ({ request }) => {
			if (model.session.kind !== "playing") return { model }
			const result = failRoll({ game: model.session.game, request })

			return result.kind === "rejected"
				? { model }
				: error(
						{ ...model, session: { kind: "playing", game: result.game } },
						"Dice failed. Roll again to retry.",
					)
		},
		CompletedPlacementFocus: () => ({ model }),
		ToggledTopology: ({ isChecked }) => ({ model: { ...model, isTopologyVisible: isChecked } }),
		FailedBoardRendering: ({ message }) => ({
			model: { ...model, renderError: Option.some(message) },
		}),
		FinishedBoardAnimation: ({ generation, id }) => ({
			model:
				generation !== current(model.session).generation
					? model
					: {
							...model,
							animationRequests: Array.filter(
								model.animationRequests,
								request => request.id !== id,
							),
						},
		}),
	})
