import { ResourceIcon } from "@/components/game/icons"
import { RESOURCES, type Resource, type ResourceHand } from "@/game/types"

type ResourceBarProps = {
	hand: ResourceHand
	devCardCount?: number
	hideZero?: boolean
}

export function ResourceBar({ hand, devCardCount = 0, hideZero = false }: ResourceBarProps) {
	const visibleResources = hideZero ? RESOURCES.filter(r => (hand[r] ?? 0) > 0) : RESOURCES

	return (
		<div className="flex min-h-12 items-center gap-3">
			{visibleResources.map((r: Resource) => (
				<ResourceIcon key={r} resource={r} count={hand[r] ?? 0} size={40} />
			))}
			{visibleResources.length === 0 && hideZero && (
				<span className="text-sm text-muted-foreground">No resources</span>
			)}
			{devCardCount > 0 && (
				<div className="relative">
					<div className="flex h-9 w-9 items-center justify-center rounded bg-purple-600 text-xs font-bold text-white">
						?
					</div>
					<span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
						{devCardCount}
					</span>
				</div>
			)}
		</div>
	)
}
