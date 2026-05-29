import type { ReactNode } from "react"

type BoardAreaProps = {
	children: ReactNode
	footer?: ReactNode
}

export function BoardArea({ children, footer }: BoardAreaProps) {
	return (
		<div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-gradient-to-b from-[oklch(0.28_0.07_250)] via-game-ocean to-[oklch(0.22_0.06_250)]">
			<div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
				{children}
			</div>
			{footer}
		</div>
	)
}
