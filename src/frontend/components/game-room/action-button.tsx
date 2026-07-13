import { Button } from "@/frontend/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/frontend/components/ui/tooltip"

type ActionButtonProps = {
	label: string
	onClick: () => void
	disabled?: boolean
	active?: boolean
	children: React.ReactNode
	count?: number
}

/** Square icon button with optional stock badge for game actions. */
export function ActionButton({
	label,
	onClick,
	disabled,
	active,
	children,
	count,
}: ActionButtonProps) {
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						type="button"
						size="icon"
						variant={active ? "default" : "secondary"}
						className="relative size-10 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"
						onClick={onClick}
						disabled={disabled}
					/>
				}
			>
				{children}
				{count !== undefined && (
					<span className="absolute -top-1 -right-1 min-w-3.5 rounded bg-background px-1 text-[10px] font-bold text-primary ring-1 ring-border">
						{count}
					</span>
				)}
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	)
}
