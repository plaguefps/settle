import { Board, createBaseBoard } from "@settle/game-model"
import { Schema } from "effect"
import { type Runtime, type Update } from "foldkit"
import { defineMessageUnion } from "foldkit/message"
import { modifyFields } from "foldkit/struct"

export const Model = Schema.Struct({ board: Board, isTopologyVisible: Schema.Boolean })

export type Model = typeof Model.Type

export const Message = defineMessageUnion({
	ClickedNewBoard: {},
	ToggledTopology: { isChecked: Schema.Boolean },
})

export type Message = typeof Message.Type

export const init: Runtime.ApplicationInit<Model, Message> = () => ({
	model: { board: createBaseBoard({ seed: 2025 }), isTopologyVisible: false },
})

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- Foldkit owns this callback signature.
export const update = (model: Model, message: Message) =>
	Message.match<Update.Return<Model, Message>>(message, {
		ClickedNewBoard: () => {
			const seed = (model.board.seed + 1) % 0x100000000

			return {
				model: modifyFields(model, { board: () => createBaseBoard({ seed }) }),
			}
		},
		ToggledTopology: ({ isChecked }) => ({
			model: modifyFields(model, { isTopologyVisible: () => isChecked }),
		}),
	})
