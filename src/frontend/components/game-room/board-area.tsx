import type { ReactNode } from "react"

type BoardAreaProps = {
	children: ReactNode
	footer?: ReactNode
}

/** Full-screen ocean backdrop for the board canvas layer. */
export function BoardArea({ children, footer }: BoardAreaProps) {
	return (
		<div
			className="relative h-full w-full overflow-hidden"
			style={{
				background:
					"radial-gradient(ellipse 85% 75% at 50% 45%, oklch(0.42 0.1 235) 0%, oklch(0.32 0.08 250) 52%, oklch(0.22 0.06 250) 100%)",
			}}
		>
			<div className="h-full w-full overflow-hidden">{children}</div>
			{footer}
		</div>
	)
}
