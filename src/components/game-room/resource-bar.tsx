import { ResourceIcon } from "@/components/game/icons"
import { RESOURCES, type Resource, type ResourceHand } from "@/game/types"

type ResourceBarProps = {
	hand: ResourceHand
	devCardCount?: number
	hideZero?: boolean
}

export function ResourceBar({ hand, devCardCount = 0, hideZero = false }: ResourceBarProps) {
	const visibleResources = hideZero
		? RESOURCES.filter((r) => (hand[r] ?? 0) > 0)
		: RESOURCES

	return (
		<div className="flex items-center gap-3 min-h-12">
			{visibleResources.map((r: Resource) => (
				<ResourceIcon key={r} resource={r} count={hand[r] ?? 0} size={40} />
			))}
			{visibleResources.length === 0 && hideZero && (
				<span className="text-sm text-muted-foreground">No resources</span>
			)}
			{devCardCount > 0 && (
				<div className="relative">
					<div className="w-9 h-9 rounded bg-purple-600 flex items-center justify-center text-white text-xs font-bold">
						?
					</div>
					<span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-primary text-primary-foreground text-[10px] font-bold">
						{devCardCount}
					</span>
				</div>
			)}
		</div>
	)
}
