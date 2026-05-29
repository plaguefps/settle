import type { ReactNode } from "react"

type BoardAreaProps = {
	children: ReactNode
	footer?: ReactNode
}

/** Full-bleed ocean gradient; board canvas is transparent outside the island. */
export function BoardArea({ children, footer }: BoardAreaProps) {
	return (
		<div
			className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
			style={{
				background:
					"radial-gradient(ellipse 85% 75% at 50% 45%, oklch(0.42 0.1 235) 0%, oklch(0.32 0.08 250) 52%, oklch(0.22 0.06 250) 100%)",
			}}
		>
			<div className="@container flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden">
				{children}
			</div>
			{footer}
		</div>
	)
}
