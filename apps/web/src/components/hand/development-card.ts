import type { DevelopmentCard, PlayDevelopmentAttempt } from "@settle/game-engine"
import type { Html } from "effect/ui/html"
import { cva } from "class-variance-authority"
import { Option } from "effect"
import { cn } from "../../lib/cn"
import { developmentWords } from "../../lib/wording"
import { focusRing } from "../ui/styles"

type PlayKind = PlayDevelopmentAttempt["kind"]

type CardWords = { readonly play: Option.Option<PlayKind>; readonly does: string }

/** What each development card does, in the few words that fit on it. */
export const cardWords = {
	knight: { play: Option.some("play-knight"), does: "Move the robber" },
	"road-building": { play: Option.some("play-road-building"), does: "Place 2 free roads" },
	"year-of-plenty": { play: Option.some("play-year-of-plenty"), does: "Take any 2 cards" },
	monopoly: { play: Option.some("play-monopoly"), does: "Take all of one kind" },
	"victory-point": { play: Option.none(), does: "1 point" },
} as const satisfies { readonly [Card in DevelopmentCard]: CardWords }

/** The size of a development card in the hand, and of one on its way there. */
export const developmentSize = cn("h-28 w-23 laptop:h-23 laptop:w-19 phone:h-20.5 phone:w-17")

export const developmentFace = cva(
	cn(
		developmentSize,
		"relative flex flex-col justify-between rounded-xl border-5 border-white px-1.75 py-2 text-left shadow-card laptop:border-4 laptop:px-1.25 laptop:py-1.5 phone:rounded-lg phone:border-3 phone:p-1.25",
	),
	{
		variants: {
			playable: {
				true: cn(
					focusRing,
					"bg-dev text-white transition-transform duration-160 ease-out enabled:active:scale-98",
				),
				false: "bg-dev-rest text-dev-ink",
			},
		},
	},
)

type WordsInput<M> = {
	readonly card: DevelopmentCard
	readonly count: number
	/** Whether it was bought this turn, so it waits for the next. */
	readonly fresh: boolean
	readonly h: Html.H<M>
}

/** What is written on a development card. */
export const developmentText = <M>({ card, count, fresh, h }: WordsInput<M>) => {
	const { play, does } = cardWords[card]
	const { name } = developmentWords[card]

	return [
		h.span
			.class(cn("text-15 leading-tight font-extrabold tracking-tight laptop:text-13 phone:text-13"))
			.children(count > 1 ? `${name} ×${count}` : name),
		h.span.class(cn("sr-only")).children(". "),
		h.span
			.class(cn("text-13 leading-tight font-medium laptop:text-12 phone:text-11"))
			.children(fresh && Option.isSome(play) ? "Next turn" : does),
	]
}
