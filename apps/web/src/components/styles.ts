import { cva } from "class-variance-authority"
import { cn } from "cn"

export const focusRing =
	"focus-visible:outline-3 focus-visible:outline-offset-5 focus-visible:outline-warning"

export const button = cva(
	cn(focusRing, "cursor-pointer border disabled:cursor-default disabled:opacity-55"),
	{
		variants: {
			intent: {
				neutral:
					"rounded-[3px] border-control-line bg-control text-black hover:bg-[#e5e5e5] active:bg-[#f5f5f5] disabled:border-control-line/30 disabled:text-[#101010]/30",
				outline: "justify-self-start rounded-sm border-brand text-brand",
				primary: "justify-self-start rounded-sm border-brand bg-brand font-semibold text-cream",
			},
			size: {
				compact: "px-1.75 py-0.5",
				small: "px-2.5 py-1 text-[14px]",
				regular: "px-3.5 py-2.5",
				full: "w-full min-w-0 p-2.25",
			},
		},
		defaultVariants: { intent: "neutral", size: "compact" },
	},
)

export const select =
	"w-full min-w-0 rounded-sm border border-line-strong bg-white px-1 py-2.5 text-ink focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-warning disabled:opacity-70"

export const numberField = cva(
	"rounded-[2px] border border-control-line bg-white text-black disabled:border-control-line/30 disabled:bg-control/30 disabled:text-[#545454]",
	{
		variants: {
			size: {
				compact: "px-0.75 py-0.5 text-[13.333px] leading-[normal]",
				full: "w-full min-w-0 p-2.25",
			},
		},
		defaultVariants: { size: "compact" },
	},
)

export const microLabel = "text-[10px] font-bold tracking-[1.8px]"
