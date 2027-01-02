import type { DevelopmentCard } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { cn } from "../../lib/cn"
import { developmentWords } from "../../lib/wording"
import { developmentPicture } from "../ui/glyph"
import { cardBadge, focusRing, handCard } from "../ui/styles"

/** A development card's frame, by whether this seat may play it now. */
export const developmentCard = cva(
	cn(
		handCard,
		focusRing,
		"relative block rounded-xl transition-transform duration-160 ease-out not-data-disabled:active:scale-98 phone:rounded-lg",
	),
	{ variants: { playable: { true: "shadow-playable", false: "shadow-card" } } },
)

type FaceInput<M> = {
	readonly card: DevelopmentCard
	readonly count: number
	/** Whether it was bought this turn, so it waits for the next. */
	readonly fresh: boolean
	readonly h: Html.H<M>
}

/** What a development card shows: its scene, its name, and whether it waits for the next turn. */
export const developmentFace = <M>({ card, count, fresh, h }: FaceInput<M>) => {
	const { name, does } = developmentWords[card]
	const soon = fresh && card !== "victory-point"

	return [
		h.span
			.class(
				cn(
					"relative block size-full overflow-hidden rounded-xl border-5 border-white bg-ink laptop:border-4 phone:rounded-lg phone:border-3",
				),
			)
			.children(
				h.span
					.class(cn("absolute inset-0", soon && "saturate-35"))
					.children(developmentPicture(h, card)),
				h.span
					.class(
						cn(
							"absolute inset-x-0 bottom-0 grid h-1/2 place-items-center content-end name-shade pb-1.5 text-14 leading-none font-extrabold tracking-tight text-white laptop:pb-1 laptop:text-12 phone:pb-1 phone:text-11",
						),
					)
					.children(
						h.span
							.class(cn("scene-name grid place-items-center text-center text-balance"))
							.children(
								name,
								...(count > 1 ? [h.span.class(cn("sr-only")).children(` ×${count}`)] : []),
							),
					),
			),
		h.span.class(cn("sr-only")).children(". "),
		h.span
			.class(
				soon
					? cn(
							"absolute top-2 left-1/2 -translate-x-1/2 rounded-md bg-ink px-1.5 py-1 text-11 leading-none font-bold whitespace-nowrap text-white",
						)
					: cn("sr-only"),
			)
			.children(soon ? "Next turn" : does),
		...(count > 1
			? [h.span.attr("aria-hidden", "true").class(cardBadge).children(String(count))]
			: []),
	]
}
