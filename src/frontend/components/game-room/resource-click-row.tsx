import { ResourceIcon } from "@/frontend/components/game/icons"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"
import { cn } from "@/shared/lib/utils"

type ResourceClickRowProps = {
	counts: ResourceHand
	onResourceClick: (resource: Resource) => void
	emptyMessage?: string
	variant: "hand" | "selected"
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
				<button
					key={r}
					type="button"
					disabled={variant === "hand" && addDisabled}
					className={cn(
						"rounded-lg p-1 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50",
						variant === "selected" && "hover:bg-emerald-500/20",
					)}
					onClick={() => onResourceClick(r)}
					aria-label={variant === "hand" ? `Add one ${r}` : `Remove one ${r}`}
				>
					<ResourceIcon resource={r} count={counts[r] ?? 0} size={40} />
				</button>
			))}
		</>
	)
}
