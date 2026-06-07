import type { ReactNode } from "react"

type BoardAreaProps = {
	children: ReactNode
	footer?: ReactNode
}

/** Warm tabletop felt behind the Pixi board canvas. */
export function BoardArea({ children, footer }: BoardAreaProps) {
	return (
		<div
			className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
			style={{
				background: `
					radial-gradient(ellipse 90% 80% at 50% 42%, oklch(0.48 0.1 145) 0%, oklch(0.38 0.09 150) 55%, oklch(0.28 0.06 155) 100%),
					linear-gradient(180deg, oklch(0.32 0.05 55) 0%, oklch(0.26 0.04 50) 100%)
				`,
			}}
		>
			<div
				className="pointer-events-none absolute inset-4 rounded-[2rem] border border-[oklch(0.55_0.06_55/0.25)] shadow-[inset_0_0_80px_oklch(0.15_0.04_50/0.35)]"
				aria-hidden
			/>
			<div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden p-2 sm:p-4">
				{children}
			</div>
			{footer ? (
				<div className="shrink-0 border-t border-[oklch(0.45_0.06_55/0.4)] bg-[oklch(0.32_0.05_55/0.95)] px-3 py-2 shadow-[0_-4px_16px_oklch(0.15_0.04_50/0.2)]">
					{footer}
				</div>
			) : null}
		</div>
	)
}
