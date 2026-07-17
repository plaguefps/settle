import type { ComponentProps } from "react"
import { CardHeader } from "@/frontend/components/ui/card"
import { cn } from "@/shared/lib/utils"

type LobbyCardHeaderProps = ComponentProps<typeof CardHeader> & {
	centered?: boolean
}

/** Compact bordered card header used by lobby panels (overrides CardHeader border padding). */
export function LobbyCardHeader({ className, centered = false, ...props }: LobbyCardHeaderProps) {
	return (
		<CardHeader
			className={cn(
				"border-b border-border/60 py-2 [.border-b]:pb-2",
				centered && "text-center",
				className,
			)}
			{...props}
		/>
	)
}
