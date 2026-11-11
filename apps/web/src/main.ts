import {
	SeatCount,
	Setup,
	SetupAttempt,
	attemptPlacement,
	createSetup,
	projectSetup,
} from "@settle/game-engine"
import { Board, Seed, createBaseBoard } from "@settle/game-model"
import { Array, Effect, Option, Schema } from "effect"
import { Command, type Runtime, type Update } from "foldkit"
import * as Dom from "foldkit/dom"
import { defineMessageUnion } from "foldkit/message"
import { modifyFields } from "foldkit/struct"
import { BoardAnimation, BoardAnimationFinished } from "./board-renderer"

export const Model = Schema.Struct({
	setup: Setup,
	animationRequests: Schema.Array(BoardAnimation),
	placementError: Schema.Option(Schema.String),
	selectedAttempt: Schema.Option(SetupAttempt),
	isTopologyVisible: Schema.Boolean,
	renderError: Schema.Option(Schema.String),
})

export type Model = typeof Model.Type

export const Message = defineMessageUnion({
	ClickedNewBoard: {},
	ClickedRestart: {},
	SelectedSeatCount: { seatCount: SeatCount },
	SelectedTarget: { attempt: Schema.Option(SetupAttempt) },
	CompletedPlacementFocus: {},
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
		selectedAttempt: Option.none(),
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
		ClickedRestart: () => ({ model: resetSetup(model, model.setup.board, model.setup.seatCount) }),
		SelectedSeatCount: ({ seatCount }) => ({
			model: resetSetup(model, model.setup.board, seatCount),
		}),
		SelectedTarget: ({ attempt }) => ({ model: { ...model, selectedAttempt: attempt } }),
		CompletedPlacementFocus: () => ({ model }),
		AttemptedPlacement: ({ attempt }) => {
			const result = attemptPlacement({ setup: model.setup, attempt })

			if (result.kind === "rejected")
				return {
					model: { ...model, placementError: Option.some(rejectionText[result.reason.kind]) },
				}

			return {
				model: {
					...model,
					setup: result.setup,
					selectedAttempt: Option.none(),
					placementError: Option.none(),
				},
				commands: [
					FocusPlacement({ complete: projectSetup(result.setup).progress.kind === "complete" }),
				],
			}
		},
		CompletedGenerateBoard: ({ board }) => ({
			model: resetSetup(model, board, model.setup.seatCount),
		}),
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

const rejectionText = {
	complete: "Setup is complete. Restart setup to place again.",
	stale: "The board has moved on. Choose a target for the current placement.",
	"wrong-seat": "It is another seat's placement. Choose a current target.",
	"wrong-phase": "The required piece has changed. Choose a current target.",
	"unknown-vertex": "That settlement location is unavailable. Choose a marked target.",
	"unknown-edge": "That road location is unavailable. Choose a marked target.",
	"occupied-vertex": "A settlement already occupies that location.",
	"adjacent-settlement": "Leave at least two edges between settlements.",
	"occupied-edge": "A road already occupies that edge.",
	"unrelated-road": "Place the road next to the settlement just placed.",
}

const resetSetup = (model: Model, board: Board, seatCount: SeatCount): Model =>
	model.setup.generation === Number.MAX_SAFE_INTEGER
		? {
				...model,
				placementError: Option.some(
					"This session cannot restart again. Reload to start a new session.",
				),
			}
		: {
				...model,
				setup: createSetup({ board, seatCount, generation: model.setup.generation + 1 }),
				animationRequests: [],
				renderError: Option.none(),
				placementError: Option.none(),
				selectedAttempt: Option.none(),
			}

export const FocusPlacement = Command.define("FocusPlacement", {
	args: { complete: Schema.Boolean },
	messages: [Message.CompletedPlacementFocus],
	execute: ({ complete }) =>
		Dom.focus(complete ? "#setup-status" : "#placement-target", { preventScroll: true }).pipe(
			Effect.ignore,
			Effect.as(Message.CompletedPlacementFocus()),
		),
})
