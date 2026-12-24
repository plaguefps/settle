import { CardVector, TurnAttempt, TurnToken } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { addCard, takeCard, noCards, totalOf } from "../../lib/cards"
import { noMenu, onRightClick } from "../ui/stepper"

const DiscardDraftMessage = UiSchema.TaggedEnum({
	ClickedPick: { resource: Resource },
	ClickedKeep: { resource: Resource },
	ClickedDiscard: {},
})

export const DiscardDraftEvents = UiSchema.TaggedEnum({ Submitted: { attempt: TurnAttempt } })

const DiscardDraftProps = Schema.Struct({
	/** The discard this seat owes. The parent keys the draft by it, so another discard starts over. */
	expected: TurnToken,
	required: Schema.Int,
	hand: CardVector,
	busy: Schema.Boolean,
})

/** Whether one more card of this resource may be picked. */
const fits = (
	picked: CardVector,
	resource: Resource,
	{ hand, required }: Pick<typeof DiscardDraftProps.Type, "hand" | "required">,
) => picked[resource] < hand[resource] && totalOf(picked) < required

/** The cards a seat picks from its hand to discard on a seven. The consumer draws them. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const DiscardDraft = Html.component({
	name: "DiscardDraft",
	props: DiscardDraftProps,
	model: Schema.Struct({ picked: CardVector }),
	message: DiscardDraftMessage,
	events: DiscardDraftEvents,
}).make({
	init: () => ({ picked: noCards }),
	update: {
		ClickedPick: ($, { resource }) =>
			fits($.model.picked, resource, $.props) ? $.evolve({ picked: addCard(resource) }) : $.model,
		ClickedKeep: ($, { resource }) =>
			$.model.picked[resource] > 0 ? $.evolve({ picked: takeCard(resource) }) : $.model,
		ClickedDiscard: $ =>
			totalOf($.model.picked) === $.props.required
				? $.emit(
						DiscardDraftEvents.Submitted({
							attempt: {
								kind: "discard",
								expected: $.props.expected,
								cards: $.model.picked,
							},
						}),
					)
				: $.model,
	},
	parts: (p, { picked }) => {
		const { busy, required } = p.props

		return {
			picked,
			total: totalOf(picked),
			/** Holds a card's buttons. A right click anywhere on it takes one back. */
			kind: p.part("div", (b, resource: Resource) =>
				b.on(
					"contextmenu",
					onRightClick({ message: DiscardDraftMessage.ClickedKeep({ resource }), busy }),
					noMenu,
				),
			),
			pick: p.part("button", (b, resource: Resource) =>
				b
					.disabled(busy || !fits(picked, resource, p.props))
					.on("click", DiscardDraftMessage.ClickedPick({ resource })),
			),
			keep: p.part("button", (b, resource: Resource) =>
				b.disabled(busy).on("click", DiscardDraftMessage.ClickedKeep({ resource })),
			),
			submit: p.part("button", b =>
				b
					.disabled(busy || totalOf(picked) !== required)
					.on("click", DiscardDraftMessage.ClickedDiscard()),
			),
		}
	},
})
