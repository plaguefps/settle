import type { ButtonHTMLAttributes, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type GameButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
	children: ReactNode
	variant?: "cta" | "secondary"
	className?: string
}

export function GameButton({
	children,
	variant = "secondary",
	className,
	...props
}: GameButtonProps) {
	if (variant === "cta") {
		return (
			<Button
				type="button"
				className={cn(
					"border-2 border-game-gold bg-gradient-to-b from-primary to-primary/85 px-5 font-game-display text-primary-foreground shadow-[0_0_14px_var(--game-gold-glow),inset_0_1px_0_rgba(255,255,255,0.2)] hover:from-primary/95 hover:to-primary/75",
					className,
				)}
				{...props}
			>
				{children}
			</Button>
		)
	}

	return (
		<Button
			type="button"
			variant="secondary"
			className={cn(
				"border border-game-gold-muted/40 bg-game-panel/90 text-card-foreground hover:bg-game-panel",
				className,
			)}
			{...props}
		>
			{children}
		</Button>
	)
}
