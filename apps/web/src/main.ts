import { Setup, SetupAttempt, attemptPlacement, createSetup } from "@settle/game-engine"
import { Board, Seed, createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Schema } from "effect"
import { Command, type Runtime, type Update } from "foldkit"
import { defineMessageUnion } from "foldkit/message"
import { modifyFields } from "foldkit/struct"
import { BoardAnimation, BoardAnimationFinished } from "./board-renderer"

export const Model = Schema.Struct({
	setup: Setup,
	animationRequests: Schema.Array(BoardAnimation),
	placementError: Schema.Option(Schema.String),
	isTopologyVisible: Schema.Boolean,
	renderError: Schema.Option(Schema.String),
})

export type Model = typeof Model.Type

export const Message = defineMessageUnion({
	ClickedNewBoard: {},
	AttemptedPlacement: { attempt: SetupAttempt },
	CompletedGenerateBoard: { board: Board },
	ToggledTopology: { isChecked: Schema.Boolean },
	FailedBoardRendering: { message: Schema.String },
	FinishedBoardAnimation: BoardAnimationFinished.fields,
})

export type Message = typeof Message.Type

export const GenerateBoard = Command.define("GenerateBoard", {
	args: { seed: Seed },
	messages: [Message.CompletedGenerateBoard],
	execute: ({ seed }) =>
		createBaseBoard({ seed }).pipe(
			Effect.orDie,
			Effect.map(board => Message.CompletedGenerateBoard({ board })),
		),
})

export const init: Runtime.ApplicationInit<Model, Message, Board> = board => ({
	model: {
		setup: createSetup({ board, seatCount: 3, generation: 0 }),
		animationRequests: [],
		placementError: Option.none(),
		isTopologyVisible: false,
		renderError: Option.none(),
	},
})

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const update = (model: Model, message: Message) =>
	Message.match<Update.Return<Model, Message>>(message, {
		ClickedNewBoard: () => ({
			model,
			commands: [GenerateBoard({ seed: (model.setup.board.seed + 1) % 0x100000000 })],
		}),
		AttemptedPlacement: ({ attempt }) => {
			const result = attemptPlacement({ setup: model.setup, attempt })

			return {
				model:
					result.kind === "accepted"
						? { ...model, setup: result.setup, placementError: Option.none() }
						: { ...model, placementError: Option.some(result.reason.kind) },
			}
		},
		CompletedGenerateBoard: ({ board }) => {
			if (model.setup.generation === Number.MAX_SAFE_INTEGER)
				return {
					model: {
						...model,
						placementError: Option.some(
							"Setup generation exhausted. Reload to start a new session.",
						),
					},
				}

			return {
				model: {
					...model,
					setup: createSetup({
						board,
						seatCount: model.setup.seatCount,
						generation: model.setup.generation + 1,
					}),
					animationRequests: [],
					renderError: Option.none(),
					placementError: Option.none(),
				},
			}
		},
		FinishedBoardAnimation: ({ generation, id }) => ({
			model:
				generation !== model.setup.generation
					? model
					: {
							...model,
							animationRequests: Array.filter(
								model.animationRequests,
								request => request.id !== id,
							),
						},
		}),
		FailedBoardRendering: ({ message }) => ({
			model: modifyFields(model, { renderError: () => Option.some(message) }),
		}),
		ToggledTopology: ({ isChecked }) => ({
			model: modifyFields(model, { isTopologyVisible: () => isChecked }),
		}),
	})
