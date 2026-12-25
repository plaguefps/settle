import type { Html } from "effect/ui/html"
import { cn } from "../../lib/cn"

/**
 * A number from 0 to 19, which is how many cards of a kind there are. It
 * rolls up or down to its next value. It only draws: the
 * consumer says the number to screen readers.
 */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view, called with the parent's h as every view is.
export const rolling = <M>(h: Html.H<M>, value: number) =>
	h.span
		.attr("aria-hidden", "true")
		.attr("data-slot", "rolling")
		.attr("data-value", String(value))
		.style({ "--value": String(value) })
		.class(cn("rolling"))
