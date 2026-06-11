import { ResourceIcon } from "@/frontend/components/game/icons"
import { Button } from "@/frontend/components/ui/button"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"
import { cn } from "@/shared/lib/utils"

type ResourceClickRowProps = {
	counts: ResourceHand
	onResourceClick: (resource: Resource) => void
	emptyMessage?: string
	variant: "hand" | "selected" | "discard"
	addDisabled?: boolean
}

/** UI for resource click row. */
export function ResourceClickRow({
	counts,
	onResourceClick,
	emptyMessage,
	variant,
	addDisabled,
}: ResourceClickRowProps) {
	const visible = RESOURCES.filter(r => (counts[r] ?? 0) > 0)

	if (visible.length === 0) {
		return emptyMessage ? (
			<span className="text-sm text-muted-foreground">{emptyMessage}</span>
		) : null
	}

	return (
		<>
			{visible.map(r => (
				<Button
					key={r}
					type="button"
					variant="ghost"
					size="icon"
					disabled={variant === "hand" && addDisabled}
					className={cn(
						"size-auto rounded-lg p-1 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50",
						variant === "selected" && "hover:bg-emerald-500/20",
						variant === "discard" && "hover:bg-destructive/20",
					)}
					onClick={() => onResourceClick(r)}
					aria-label={
						variant === "hand"
							? `Add one ${r}`
							: variant === "discard"
								? `Return one ${r} to hand`
								: `Remove one ${r}`
					}
				>
					<ResourceIcon resource={r} count={counts[r] ?? 0} size={40} />
				</Button>
			))}
		</>
	)
}
