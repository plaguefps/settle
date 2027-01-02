import { CardVector } from "@settle/game-engine"
import { Resource } from "@settle/game-model"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { NumberField, type NumberFieldProps } from "effect/ui/kit"

const SteppersProps = Schema.Struct({
	counts: CardVector,
	/** The most of each kind that may be picked now. */
	most: CardVector,
	busy: Schema.Boolean,
})

const SteppersMessage = UiSchema.TaggedEnum({
	UpdatedCount: { resource: Resource, count: Schema.Int },
	RightClicked: { resource: Resource },
	PointedAt: { resource: Resource },
	TypedIn: { resource: Resource },
	Left: { resource: Resource },
})

export const SteppersEvents = UiSchema.TaggedEnum({
	Updated: { resource: Resource, count: Schema.Int },
})

/**
 * How many of each resource are picked, one `NumberField` each. A right click
 * anywhere on one takes a card back. The consumer owns the counts and draws
 * the parts, with `stepper`.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a component is called with the parent's h, as Effect UI defines it.
export const Steppers = Html.component({
	name: "Steppers",
	props: SteppersProps,
	model: Schema.Struct({
		/** The one whose text box a pointer's press focused. A ring there would only follow the mouse. */
		pointed: Schema.Option(Resource),
	}),
	message: SteppersMessage,
	events: SteppersEvents,
}).make({
	init: () => ({ pointed: Option.none() }),
	update: {
		UpdatedCount: ($, { resource, count }) => $.emit(SteppersEvents.Updated({ resource, count })),
		RightClicked: ($, { resource }) => {
			const count = $.props.counts[resource]

			return !$.props.busy && count > 0
				? $.emit(SteppersEvents.Updated({ resource, count: count - 1 }))
				: $.model
		},
		PointedAt: ($, { resource }) => $.evolve({ pointed: Option.some(resource) }),
		TypedIn: $ => $.evolve({ pointed: Option.none() }),
		Left: ($, { resource }) =>
			Option.contains($.model.pointed, resource) ? $.evolve({ pointed: Option.none() }) : $.model,
	},
	parts: (p, { pointed }) => {
		const { counts, most, busy } = p.props

		const field = (resource: Resource) => ({
			key: resource,
			props: {
				value: counts[resource],
				min: 0,
				max: Math.max(most[resource], counts[resource]),
				smallStep: 1,
				format: { maximumFractionDigits: 0 },
				locale: "en",
				// Only read-only while busy, so the text box keeps the focus.
				readOnly: busy,
				disabled: most[resource] === 0 && counts[resource] === 0,
			},
			onEmit: {
				// An emptied text box is no cards.
				Updated: ({ value }: Pick<NumberFieldProps, "value">) =>
					SteppersMessage.UpdatedCount({ resource, count: value ?? 0 }),
				// oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
				Committed: () => undefined,
			},
		})

		const own = {
			counts,
			/** Holds one kind's buttons and text box. */
			kind: p.part("div", (b, resource: Resource) =>
				b.on("pointerdown", SteppersMessage.PointedAt({ resource })).on(
					"contextmenu",
					({ pointerType }) =>
						// A long press on a touch screen is reported as a right click too.
						// oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
						pointerType === "touch" ? undefined : SteppersMessage.RightClicked({ resource }),
					// Keeps the browser's own menu closed over the cards, even with none left to take back.
					{ preventDefault: "always" },
				),
			),
			/** Goes on the text box, under the field's own part. */
			watched: p.part("input", (b, resource: Resource) =>
				(Option.contains(pointed, resource) ? b.attr("data-pointed", "") : b)
					.on("keydown", SteppersMessage.TypedIn({ resource }))
					.on("blur", SteppersMessage.Left({ resource })),
			),
		}

		return p.child(NumberField, {
			...field("lumber"),
			parts: lumber =>
				p.child(NumberField, {
					...field("brick"),
					parts: brick =>
						p.child(NumberField, {
							...field("wool"),
							parts: wool =>
								p.child(NumberField, {
									...field("grain"),
									parts: grain =>
										p.child(NumberField, {
											...field("ore"),
											parts: ore => ({ ...own, fields: { lumber, brick, wool, grain, ore } }),
										}),
								}),
						}),
				}),
		})
	},
})
