import { cva } from "class-variance-authority"
import { cn } from "cn"

export const focusRing = cn(
	"focus-visible:outline-3 focus-visible:outline-offset-5 focus-visible:outline-warning",
)

export const button = cva(
	cn(focusRing, "cursor-pointer border disabled:cursor-default disabled:opacity-55"),
	{
		variants: {
			intent: {
				neutral:
					"rounded-control border-control-line bg-control text-black hover:bg-control-hover active:bg-control-active disabled:border-control-line/30 disabled:text-control-ink/30",
				outline: "justify-self-start rounded-sm border-brand text-brand",
				primary: "justify-self-start rounded-sm border-brand bg-brand font-semibold text-cream",
			},
			size: {
				compact: "px-1.75 py-0.5",
				small: "px-2.5 py-1 text-14",
				regular: "px-3.5 py-2.5",
				full: "w-full min-w-0 p-2.25",
			},
		},
		defaultVariants: { intent: "neutral", size: "compact" },
	},
)

export const select = cn(
	"w-full min-w-0 rounded-sm border border-line-strong bg-white px-1 py-2.5 text-ink focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-warning disabled:opacity-70",
)

export const numberField = cva(
	"rounded-xs border border-control-line bg-white text-black disabled:border-control-line/30 disabled:bg-control/30 disabled:text-control-disabled",
	{
		variants: {
			size: {
				compact: "px-0.75 py-0.5 text-field leading-field",
				full: "w-full min-w-0 p-2.25",
			},
		},
		defaultVariants: { size: "compact" },
	},
)

export const microLabel = cn("text-10 font-bold tracking-label")
