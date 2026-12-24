import { CardVector, TurnAttempt, TurnToken } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { cardsOf, noCards, totalOf } from "../../lib/cards"
import { pressable } from "../ui/pressable"
import { Steppers } from "../ui/steppers"

const DiscardDraftMessage = UiSchema.TaggedEnum({
	UpdatedCount: { resource: Resource, count: Schema.Int },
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

/** The most of each resource that may be picked, with the others as they are. */
const mostOf = (
	picked: CardVector,
	{ hand, required }: Pick<typeof DiscardDraftProps.Type, "hand" | "required">,
) =>
	cardsOf(resource =>
		Math.min(hand[resource], picked[resource] + Math.max(0, required - totalOf(picked))),
	)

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
		UpdatedCount: ($, { resource, count }) =>
			$.evolve({
				picked: {
					...$.model.picked,
					[resource]: Math.min(count, mostOf($.model.picked, $.props)[resource]),
				},
			}),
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

		return p.child(Steppers, {
			props: { counts: picked, most: mostOf(picked, p.props), busy },
			onEmit: { Updated: update => DiscardDraftMessage.UpdatedCount(update) },
			parts: steppers => ({
				steppers,
				total: totalOf(picked),
				submit: p.part("button", b =>
					pressable({
						element: b,
						disabled: busy || totalOf(picked) !== required,
						onPress: DiscardDraftMessage.ClickedDiscard(),
					}),
				),
			}),
		})
	},
})
