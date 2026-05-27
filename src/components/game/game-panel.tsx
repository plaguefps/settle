import type { VariantProps } from "class-variance-authority"
import type { CSSProperties, ReactNode } from "react"
import { gamePanelVariants } from "@/lib/game-panel-classes"
import { cn } from "@/lib/utils"

type GamePanelProps = VariantProps<typeof gamePanelVariants> & {
	children: ReactNode
	className?: string
	title?: string
	titleClassName?: string
	style?: CSSProperties
}

export function GamePanel({
	children,
	className,
	variant,
	title,
	titleClassName,
	style,
}: GamePanelProps) {
	return (
		<div className={cn(gamePanelVariants({ variant }), className)} style={style}>
			{title ? (
				<h2
					className={cn(
						"border-b border-game-gold-muted/30 px-3 py-2 font-game-display text-sm font-semibold tracking-wide text-primary-foreground/95 uppercase",
						titleClassName,
					)}
				>
					{title}
				</h2>
			) : null}
			{children}
		</div>
	)
}
