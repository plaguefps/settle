import type { Resource } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { cn } from "../cn"

type Drawing = { readonly body: string; readonly detail: string }

/** Each resource as two paths: a body in the text colour and a lighter detail over it. */
const drawings = {
	lumber: {
		body: "M4 9.5 15.5 4a3.6 3.6 0 0 1 4.6 1.9 3.6 3.6 0 0 1-1.7 4.7L7 16z M4.2 9.3a3.7 3.7 0 1 0 3 6.8 3.7 3.7 0 0 0-3-6.8z M9.5 17.6l9.8-4.7a2.9 2.9 0 1 1 2.3 5.3l-9.4 3.3z",
		detail: "M4.9 11a1.9 1.9 0 1 0 1.6 3.4A1.9 1.9 0 0 0 4.9 11z",
	},
	wool: {
		body: "M7 8.2A3.4 3.4 0 0 1 12 6a3.4 3.4 0 0 1 5.3 2.4 3.3 3.3 0 0 1 .8 6 3.4 3.4 0 0 1-4.6 2.2 3.6 3.6 0 0 1-5 0 3.4 3.4 0 0 1-4-3 3.4 3.4 0 0 1 2.5-5.4z M8 16h1.8v4H8z M13.6 16h1.8v4h-1.8z",
		detail: "M16.6 8.6c2-.8 4.6.2 5 2 .2 1.4-1.2 2.8-2.7 2.8-1.7 0-3-1.5-3-3 0-.8.2-1.5.7-1.8z",
	},
	grain: {
		body: "M11.2 9h1.6v12.5h-1.6z M12 1.8c1.9 1.7 1.9 4 0 5.7-1.9-1.7-1.9-4 0-5.7z M12.8 10.4c.1-2.6 1.7-4.2 4.3-4.3-.1 2.6-1.7 4.2-4.3 4.3z M11.2 10.4C8.600 10.300 7 8.700 6.900 6.100c2.600.1 4.200 1.700 4.300 4.300z M12.800 15c.1-2.600 1.700-4.200 4.300-4.300-.1 2.600-1.700 4.200-4.300 4.300z M11.200 15c-2.600-.1-4.200-1.700-4.300-4.300 2.600.1 4.200 1.700 4.300 4.300z",
		detail: "",
	},
	brick: {
		body: "M2.500 13.200h9v6.300h-9z M12.500 13.200h9v6.300h-9z M7.500 5.800h9v6.300h-9z",
		detail: "M2.500 13.200h9v1.800h-9z M12.500 13.200h9v1.800h-9z M7.500 5.800h9v1.800h-9z",
	},
	ore: {
		body: "M2.500 18.800 6 10.300l5.300-5.800 6 2.600 4.200 7.200-1.800 4.900z",
		detail:
			"M11.300 4.500 9.500 11l5.700 2.200 2.100-6.100z M9.500 11 6 10.300l-3.500 8.500 5.200-2.300z",
	},
} as const satisfies Record<Resource, Drawing>

/** A resource's glyph, as large as its box. Text beside it, or the label on its control, names it. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view, called with the parent's h as every view is.
export const glyph = <M>(h: Html.H<M>, resource: Resource) =>
	h.svg
		.class(cn("block size-full"))
		.attrs({ viewBox: "0 0 24 24", "aria-hidden": "true" })
		.children(
			h.path.attrs({ d: drawings[resource].body, fill: "currentColor" }),
			h.path.attrs({ d: drawings[resource].detail, fill: "#fff", "fill-opacity": "0.45" }),
		)
