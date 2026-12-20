import type { Resource } from "@settle/game-model"
import { cva } from "class-variance-authority"
import { cn } from "../cn"

export const focusRing = cn(
	"focus-visible:outline-3 focus-visible:outline-offset-5 focus-visible:outline-warning",
)

/** The ring of an element whose neighbours are close. */
export const tightRing = cn(
	"focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-warning",
)

export const button = cva(
	cn(focusRing, "cursor-pointer border disabled:cursor-default disabled:opacity-55"),
	{
		variants: {
			intent: {
				outline: "justify-self-start rounded-sm border-brand text-brand",
				primary: "justify-self-start rounded-sm border-brand bg-brand font-semibold text-cream",
			},
			size: {
				small: "px-2.5 py-1 text-14",
				regular: "px-3.5 py-2.5",
			},
		},
		defaultVariants: { intent: "outline", size: "regular" },
	},
)

/** A button of the game screen. A disabled one keeps its text readable, since it may say why. */
export const action = cva(
	cn(
		tightRing,
		"min-h-10 cursor-pointer rounded-md border px-3 py-1.5 text-15 font-semibold disabled:cursor-default disabled:border-line disabled:bg-transparent disabled:text-muted",
	),
	{
		variants: {
			tone: {
				primary: "border-brand bg-brand text-cream hover:bg-brand-hover",
				plain: "border-line-strong bg-white text-ink hover:border-brand hover:bg-cream",
				pressed: "border-brand bg-target-active text-ink",
			},
		},
		defaultVariants: { tone: "plain" },
	},
)

/** A resource card: its colour says what it is, and its text says so too. */
export const resourceCard = cva(
	cn(
		tightRing,
		"flex min-h-11 min-w-0 flex-col items-center justify-center rounded-md border border-ink/30 px-1 py-1 text-12 leading-tight text-ink",
	),
	{
		variants: {
			resource: {
				lumber: "bg-lumber",
				wool: "bg-wool",
				grain: "bg-grain",
				brick: "bg-brick",
				ore: "bg-ore",
			} satisfies { readonly [Name in Resource]: string },
			pressable: {
				true: "cursor-pointer hover:border-ink disabled:cursor-default disabled:opacity-60 disabled:hover:border-ink/30",
				false: "",
			},
		},
		defaultVariants: { pressable: false },
	},
)

export const tag = cva(
	"rounded-full border border-line-strong px-1.5 text-11 leading-normal font-semibold text-muted-strong",
)

export const microLabel = cn("text-10 font-bold tracking-label")
