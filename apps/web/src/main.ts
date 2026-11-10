import { Board, Seed, createBaseBoard } from "@settle/game-model"
import { Effect, Option, Schema } from "effect"
import { Command, type Runtime, type Update } from "foldkit"
import { defineMessageUnion } from "foldkit/message"
import { modifyFields } from "foldkit/struct"

export const Model = Schema.Struct({
	board: Board,
	isTopologyVisible: Schema.Boolean,
	renderError: Schema.Option(Schema.String),
})

export type Model = typeof Model.Type

export const Message = defineMessageUnion({
	ClickedNewBoard: {},
	CompletedGenerateBoard: { board: Board },
	ToggledTopology: { isChecked: Schema.Boolean },
	FailedBoardRendering: { message: Schema.String },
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
	model: { board, isTopologyVisible: false, renderError: Option.none() },
})

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const update = (model: Model, message: Message) =>
	Message.match<Update.Return<Model, Message>>(message, {
		ClickedNewBoard: () => ({
			model,
			commands: [GenerateBoard({ seed: (model.board.seed + 1) % 0x100000000 })],
		}),
		CompletedGenerateBoard: ({ board }) => ({
			model: modifyFields(model, { board: () => board }),
		}),
		FailedBoardRendering: ({ message }) => ({
			model: modifyFields(model, { renderError: () => Option.some(message) }),
		}),
		ToggledTopology: ({ isChecked }) => ({
			model: modifyFields(model, { isTopologyVisible: () => isChecked }),
		}),
	})
