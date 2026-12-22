import type { Resource } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { resourcePictures } from "../../art/resources"
import { cn } from "../../lib/cn"

/** A resource's picture, as large as its box. Text beside it, or the label on its control, names it. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view, called with the parent's h as every view is.
export const glyph = <M>(h: Html.H<M>, resource: Resource) =>
	h.img
		.class(cn("pointer-events-none block size-full object-contain select-none"))
		.attrs({ src: resourcePictures[resource], alt: "", "aria-hidden": "true", draggable: "false" })
