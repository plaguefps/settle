import { UiSchema } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { CardVector, TurnAttempt, TurnToken } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Array, Option, Result, Schema } from "effect"
import { blankCards, CardFields, parseCards } from "../app/message"

const DiscardDraftMessage = UiSchema.TaggedEnum({
	EditedCards: { resource: Resource, value: Schema.String },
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

/** The cards entered so far, and whether they are exactly what this seat owes and holds. */
const selection = (
	fields: CardFields,
	{ required, hand }: Pick<typeof DiscardDraftProps.Type, "required" | "hand">,
) => {
	const cards = Result.getSuccess(parseCards(fields))

	const sum = Option.match(cards, {
		onNone: () => 0,
		onSome: cards => Array.reduce(Resource.literals, 0, (sum, resource) => sum + cards[resource]),
	})

	return {
		sum,
		discard: Option.filter(
			cards,
			cards =>
				sum === required &&
				Array.every(Resource.literals, resource => cards[resource] <= hand[resource]),
		),
	}
}

/** The cards a seat picks to discard on a seven. The consumer draws the fields and the button. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const DiscardDraft = Html.component({
	name: "DiscardDraft",
	props: DiscardDraftProps,
	model: Schema.Struct({ fields: CardFields }),
	message: DiscardDraftMessage,
	events: DiscardDraftEvents,
}).make({
	init: () => ({ fields: blankCards }),
	update: {
		EditedCards: ($, { resource, value }) =>
			$.evolve({ fields: fields => ({ ...fields, [resource]: value }) }),
		ClickedDiscard: $ => {
			const { discard } = selection($.model.fields, $.props)

			return Option.match(discard, {
				onNone: () => $.model,
				onSome: cards =>
					$.emit(
						DiscardDraftEvents.Submitted({
							attempt: { kind: "discard", expected: $.props.expected, cards },
						}),
					),
			})
		},
	},
	parts: (p, model) => {
		const { sum, discard } = selection(model.fields, p.props)

		return {
			sum,
			ready: Option.isSome(discard),
			field: p.part("input", (b, resource: Resource) =>
				b
					.value(model.fields[resource])
					.disabled(p.props.busy)
					.on("input", ({ value }) => DiscardDraftMessage.EditedCards({ resource, value })),
			),
			submit: p.part("button", b =>
				b
					.disabled(p.props.busy || Option.isNone(discard))
					.on("click", DiscardDraftMessage.ClickedDiscard()),
			),
		}
	},
})
