import type { Steppers } from "./steppers"
import type { Resource } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { cn } from "../../lib/cn"
import { glyph } from "./glyph"
import { rolling } from "./rolling"
import { cardBadge, cardFace, focusRing } from "./styles"

export const stepRow = cn("flex justify-center gap-1.75 phone:gap-1")

type AddClassInput = { readonly resource: Resource; readonly count: number }

/** The card that adds one more of its kind. Once some are picked it stays bright, even with no more to add. */
const addClass = ({ resource, count }: AddClassInput) =>
	cn(
		cardFace({ resource }),
		focusRing,
		"relative grid aspect-card h-18 justify-self-center phone:h-16.5 phone:after:absolute phone:after:-inset-x-2 phone:after:inset-y-0 lying:h-12.5 place-items-center rounded-xl transition-press duration-140 ease-out not-data-disabled:active:scale-95",
		count === 0 && "data-disabled:opacity-35",
	)

const lessClass = cn(
	focusRing,
	"h-11 w-6.5 relative phone:size-9 phone:bg-ink/7 phone:after:absolute phone:after:-inset-1 rounded-lg text-22 leading-none font-extrabold not-data-disabled:active:scale-95",
)

type Fields = Parameters<Parameters<typeof Steppers>[1]["view"]>[0]

type StepperInput<M> = {
	readonly steppers: Fields
	readonly resource: Resource
	/** The ids of the card, which adds one, and of the minus under it. */
	readonly ids: { readonly add: string; readonly less: string }
	/** What stands under the picture, such as the bank's rate. */
	readonly note: string
	/** How many of the hand are not picked yet. A phone says so here, since its hand lies under the sheet. */
	readonly left: number
	/** What marks the card once some of its kind are picked. */
	readonly picked: string
	readonly h: Html.H<M>
}

/**
 * One kind of card to pick from: a press on the card adds one, the minus takes
 * one back, and the number between them can be typed over.
 */
export const stepper = <M>({ steppers, resource, ids, note, left, picked, h }: StepperInput<M>) => {
	const field = steppers.fields[resource]
	const count = steppers.counts[resource]

	return steppers
		.kind(
			field.root(h.div.key(resource).class(cn("relative grid w-13.5 phone:w-16 phone:min-w-0"))),
			resource,
		)
		.children(
			field
				.increment({
					element: h.button
						.id(ids.add)
						.attr("aria-label", `One more ${resource}${left > 0 ? `, ${left} left` : ""}`)
						.class(cn(addClass({ resource, count }), count > 0 && picked)),
				})
				.children(
					h.span
						.class(cn("size-11 lying:size-8", note !== "" && "-translate-y-2"))
						.children(glyph(h, resource)),
					h.span
						.id(`${ids.add}-note`)
						.class(cn("absolute bottom-1 text-12 font-bold"))
						.children(note),
					...(left > 0
						? [
								h.span
									.attr("aria-hidden", "true")
									.class(cn(cardBadge, "hidden phone:grid"))
									.children(String(left)),
							]
						: []),
				),
			h.div.class(cn("flex h-11 items-center justify-center lying:h-9.5")).children(
				...(count > 0
					? [
							field
								.decrement({
									element: h.button
										.key("less")
										.id(ids.less)
										.attr("aria-label", `One ${resource} less`)
										.class(lessClass),
								})
								.children("−"),
						]
					: []),
				// The text box lies unseen over the number, which rolls as no text in a box can.
				h.span
					.key("count")
					.class(
						cn(
							"relative min-w-6.5 text-center text-20 font-extrabold tabular-nums",
							count === 0 && "text-soft",
						),
					)
					.children(
						rolling(h, count),
						steppers.watched(
							field.input(
								h.input
									.id(`${ids.add}-count`)
									.attr("aria-label", resource)
									.attr("aria-describedby", `${ids.add}-note`)
									.class(
										cn(
											focusRing,
											"absolute inset-0 w-full rounded-md bg-transparent text-center text-transparent caret-ink selection:bg-focus/30 selection:text-transparent focus-visible:outline-offset-0 data-pointed:caret-transparent data-pointed:outline-none",
										),
									),
							),
							resource,
						),
					),
			),
		)
}
