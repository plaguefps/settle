import type { Resource } from "@settle/game-model"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { cn } from "../../lib/cn"
import { glyph } from "./glyph"
import { cardBadge, cardFace, focusRing } from "./styles"

export const stepRow = cn("flex justify-center gap-1.75 phone:gap-1")

/** A disabled button takes no right click, and in some browsers neither does what it lies in, so it lets it through. */
export const rightClickable = cn("disabled:pointer-events-none")

type RightClickInput<M> = { readonly message: M; readonly busy: boolean }

/** Sends `message` on a right click. A long press on a touch screen is reported as one too, and does nothing. */
export const onRightClick =
	<M>({ message, busy }: RightClickInput<M>) =>
	({ pointerType }: Html.PointerPayload) =>
		// oxlint-disable-next-line anti-slop-effect/no-nullish-absence -- Effect UI reads `undefined` as no message.
		busy || pointerType === "touch" ? undefined : message

/** Keeps the browser's own menu closed over the cards, even with none left to take back. */
export const noMenu = { preventDefault: "always" } as const

type AddClassInput = { readonly resource: Resource; readonly count: number }

/** The card that adds one more of its kind. Once some are picked it stays bright, even with no more to add. */
export const addClass = ({ resource, count }: AddClassInput) =>
	cn(
		cardFace({ resource }),
		focusRing,
		rightClickable,
		"relative grid h-16.5 w-13.5 phone:w-full lying:h-12.5 place-items-center rounded-xl transition-press duration-140 ease-out enabled:active:scale-95",
		count === 0 && "disabled:opacity-35",
	)

export const lessClass = cn(
	focusRing,
	"h-11 w-6.5 relative phone:size-9 phone:bg-ink/7 phone:after:absolute phone:after:-inset-1 rounded-lg text-22 leading-none font-extrabold enabled:active:scale-95",
)

type AddFaceInput<M> = {
	readonly resource: Resource
	/** What stands under the picture, such as the bank's rate. */
	readonly note: string
	/** How many of the hand are not picked yet. A phone says so here, since its hand lies under the sheet. */
	readonly left: number
	readonly h: Html.H<M>
}

export const addFace = <M>({ resource, note, left, h }: AddFaceInput<M>) => [
	h.span
		.class(cn("size-11 lying:size-8", note !== "" && "-translate-y-2"))
		.children(glyph(h, resource)),
	h.span.class(cn("sr-only")).children(`${resource} `),
	h.span.class(cn("absolute bottom-1 text-12 font-bold")).children(note),
	...(left > 0
		? [
				h.span
					.class(cn(cardBadge, "hidden phone:grid"))
					.children(
						h.span.children(
							h.span.class(cn("sr-only")).children(", "),
							String(left),
							h.span.class(cn("sr-only")).children(" left"),
						),
					),
			]
		: []),
]

type StepperInput<M, R> = {
	/** How many are picked. */
	readonly count: number
	/** The button that adds one card, drawn with `addClass` and `addFace`. */
	readonly add: View.Content<M, R>
	/** The button that takes one back. It shows once there is one to take. */
	readonly less: View.Content<M, R>
	readonly h: Html.H<M>
}

export const stepperClass = cn("grid w-13.5 phone:w-16 phone:min-w-0")

/** One kind of card to pick from, with how many are picked under it. The consumer puts it in a `stepperClass` box. */
export const stepper = <M, R = never>({ count, add, less, h }: StepperInput<M, R>) => [
	add,
	h.div
		.class(cn("flex h-11 items-center justify-center lying:h-9.5"))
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
]
