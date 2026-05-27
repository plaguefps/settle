import type { ReactNode } from "react"

type BoardAreaProps = {
	children: ReactNode
	footer?: ReactNode
}

const OCEAN_NOISE_SVG = `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.4'/%3E%3C/svg%3E")`

export function BoardArea({ children, footer }: BoardAreaProps) {
	return (
		<div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-game-ocean">
			<div
				className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,var(--game-ocean)_55%,var(--game-ocean-deep)_100%)]"
				aria-hidden
			/>
			<div
				className="pointer-events-none absolute inset-0 opacity-[0.07]"
				style={{ backgroundImage: OCEAN_NOISE_SVG }}
				aria-hidden
			/>
			<div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
				{children}
			</div>
			{footer}
		</div>
	)
}
