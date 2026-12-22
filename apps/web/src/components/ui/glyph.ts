import type { DevelopmentCard } from "@settle/game-engine"
import type { Resource } from "@settle/game-model"
import type { Html } from "effect/ui/html"
import { developmentPictures } from "../../art/development"
import { resourcePictures } from "../../art/resources"
import { cn } from "../../lib/cn"

/** A resource's picture, as large as its box. Text beside it, or the label on its control, names it. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view, called with the parent's h as every view is.
export const glyph = <M>(h: Html.H<M>, resource: Resource) =>
	h.img
		.class(cn("pointer-events-none block size-full object-contain select-none"))
		.attrs({ src: resourcePictures[resource], alt: "", "aria-hidden": "true", draggable: "false" })

/** A development card's scene, which fills its box from the top. The card's name stands under it. */
// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a view, called with the parent's h as every view is.
export const developmentPicture = <M>(h: Html.H<M>, card: DevelopmentCard) =>
	h.img
		.class(cn("pointer-events-none block size-full object-cover object-top select-none"))
		.attrs({ src: developmentPictures[card], alt: "", "aria-hidden": "true", draggable: "false" })
