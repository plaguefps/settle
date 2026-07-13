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
					"radial-gradient(ellipse 85% 75% at 50% 45%, color-mix(in oklch, var(--game-ocean) 70%, oklch(0.5 0.1 235)) 0%, var(--game-ocean) 52%, color-mix(in oklch, var(--game-ocean) 75%, black) 100%)",
			}}
		>
			<div className="h-full w-full overflow-hidden">{children}</div>
			{footer}
		</div>
	)
}
