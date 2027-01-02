import type { Html } from "effect/ui/html"
import { cn } from "../../lib/cn"

type SwapSignInput<M> = {
	/** Struck through, for trades that do not happen. */
	readonly struck: boolean
	readonly h: Html.H<M>
}

/** Cards that change hands: an arrow each way. */
export const swapSign = <M>({ struck, h }: SwapSignInput<M>) =>
	h.svg
		.attrs({
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "2.5",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
		})
		.class(cn("size-6 flex-none"))
		.children(
			h.path.attr("d", "M4 8h16M16 4l4 4-4 4M20 16H4M8 12l-4 4 4 4"),
			...(struck ? [h.path.attr("d", "M4 21 20 3")] : []),
		)
