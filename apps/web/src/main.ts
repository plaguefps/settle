import { Board, Seed, createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Schema } from "effect"
import { Command, type Runtime, type Update } from "foldkit"
import { defineMessageUnion } from "foldkit/message"
import { modifyFields } from "foldkit/struct"
import { BoardAnimations, BoardAnimationFinished } from "./board-renderer"

export const Model = Schema.Struct({
	board: Board,
	boardAnimations: BoardAnimations,
	isTopologyVisible: Schema.Boolean,
	renderError: Schema.Option(Schema.String),
})

export type Model = typeof Model.Type

export const Message = defineMessageUnion({
	ClickedNewBoard: {},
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
		board,
		boardAnimations: { generation: 0, requests: [] },
		isTopologyVisible: false,
		renderError: Option.none(),
	},
})

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const update = (model: Model, message: Message) =>
	Message.match<Update.Return<Model, Message>>(message, {
		ClickedNewBoard: () => ({
			model,
			commands: [GenerateBoard({ seed: (model.board.seed + 1) % 0x100000000 })],
		}),
		CompletedGenerateBoard: ({ board }) => ({
			model: modifyFields(model, {
				board: () => board,
				boardAnimations: current => ({ generation: current.generation + 1, requests: [] }),
			}),
		}),
		FinishedBoardAnimation: ({ generation, id }) => ({
			model:
				generation !== model.boardAnimations.generation
					? model
					: modifyFields(model, {
							boardAnimations: current => ({
								...current,
								requests: Array.filter(current.requests, request => request.id !== id),
							}),
						}),
		}),
		FailedBoardRendering: ({ message }) => ({
			model: modifyFields(model, { renderError: () => Option.some(message) }),
		}),
		ToggledTopology: ({ isChecked }) => ({
			model: modifyFields(model, { isTopologyVisible: () => isChecked }),
		}),
	})
