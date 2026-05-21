import type { ReactNode } from "react"

type BoardAreaProps = {
	children: ReactNode
	footer?: ReactNode
}

export function BoardArea({ children, footer }: BoardAreaProps) {
	return (
		<div className="flex-1 flex flex-col min-w-0 min-h-0 bg-game-ocean relative overflow-hidden">
			<div className="flex-1 flex items-center justify-center p-4 min-h-0 overflow-auto">
				{children}
			</div>
			{footer}
		</div>
	)
}
