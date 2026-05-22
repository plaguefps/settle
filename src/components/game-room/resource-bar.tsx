import type { PlayerPrivateState } from "@/game/protocol/messages"
import { DevCardInventory } from "@/components/game-room/dev-card-inventory"
import { ResourceIcon } from "@/components/game/icons"
import { RESOURCES, type Resource, type ResourceHand } from "@/game/types"
import { cn } from "@/lib/utils"

type ResourceBarProps = {
	hand: ResourceHand
	devCards?: PlayerPrivateState["devCards"]
	hideZero?: boolean
	discardSelection?: ResourceHand
	onResourceClick?: (resource: Resource) => void
}

export function ResourceBar({
	hand,
	devCards = [],
	hideZero = false,
	discardSelection,
	onResourceClick,
}: ResourceBarProps) {
	const visibleResources = hideZero ? RESOURCES.filter(r => (hand[r] ?? 0) > 0) : RESOURCES
	const selectable = Boolean(onResourceClick)

	return (
		<div className="flex min-h-12 flex-wrap items-center gap-3">
			{visibleResources.map((r: Resource) => {
				const inHand = hand[r] ?? 0
				const discarding = discardSelection?.[r] ?? 0
				const displayCount = selectable ? inHand - discarding : inHand
				const content = <ResourceIcon resource={r} count={displayCount} size={40} />

				if (!selectable) {
					return <span key={r}>{content}</span>
				}

				return (
					<button
						key={r}
						type="button"
						className={cn(
							"rounded-lg p-1 transition-colors hover:bg-white/10",
							discarding > 0 && "opacity-70 ring-2 ring-destructive ring-offset-2 ring-offset-card",
						)}
						onClick={() => onResourceClick?.(r)}
						aria-label={`${r}: ${displayCount} remaining after discarding ${discarding}`}
					>
						{content}
					</button>
				)
			})}
			{visibleResources.length === 0 && hideZero && devCards.length === 0 && (
				<span className="text-sm text-muted-foreground">No resources</span>
			)}
			<DevCardInventory devCards={devCards} />
		</div>
	)
}
