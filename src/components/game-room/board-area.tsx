import type { ReactNode } from "react"

type BoardAreaProps = {
	children: ReactNode
	footer?: ReactNode
}

export function BoardArea({ children, footer }: BoardAreaProps) {
	return (
		<div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-game-ocean">
			<div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
				{children}
			</div>
			{footer}
		</div>
	)
}
