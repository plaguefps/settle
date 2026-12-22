import type { Resource } from "@settle/game-model"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { cn } from "../../lib/cn"
import { glyph } from "./glyph"
import { cardFace, focusRing } from "./styles"

export const stepRow = cn("flex justify-center gap-1.75 phone:gap-1.5")

type AddClassInput = { readonly resource: Resource; readonly count: number }

/** The card that adds one more of its kind. Once some are picked it stays bright, even with no more to add. */
export const addClass = ({ resource, count }: AddClassInput) =>
	cn(
		cardFace({ resource }),
		focusRing,
		"relative grid h-16.5 w-13.5 place-items-center rounded-xl transition duration-140 ease-out enabled:active:scale-95",
		count === 0 && "disabled:opacity-35",
	)

export const lessClass = cn(
	focusRing,
	"h-11 w-6.5 rounded-lg text-22 leading-none font-extrabold enabled:active:scale-95",
)

type AddFaceInput<M> = {
	readonly resource: Resource
	/** What stands under the picture, such as the bank's rate. */
	readonly note: string
	readonly h: Html.H<M>
}

export const addFace = <M>({ resource, note, h }: AddFaceInput<M>) => [
	h.span.class(cn("size-11", note !== "" && "-translate-y-2")).children(glyph(h, resource)),
	h.span.class(cn("sr-only")).children(`${resource} `),
	h.span.class(cn("absolute bottom-1 text-12 font-bold")).children(note),
]

type StepperInput<M, R> = {
	readonly resource: Resource
	/** How many are picked. */
	readonly count: number
	/** The button that adds one card, drawn with `addClass` and `addFace`. */
	readonly add: View.Content<M, R>
	/** The button that takes one back. It shows once there is one to take. */
	readonly less: View.Content<M, R>
	readonly h: Html.H<M>
}

/** One kind of card to pick from, with how many are picked under it. */
export const stepper = <M, R = never>({ resource, count, add, less, h }: StepperInput<M, R>) =>
	h.div
		.key(resource)
		.class(cn("grid w-13.5"))
		.children(
			add,
			h.div
				.class(cn("flex h-11 items-center justify-center"))
				.children(
					...(count > 0 ? [less] : []),
					h.span
						.class(
							cn(
								"min-w-6.5 text-center text-20 font-extrabold tabular-nums",
								count === 0 && "text-soft",
							),
						)
						.children(String(count)),
				),
		)
