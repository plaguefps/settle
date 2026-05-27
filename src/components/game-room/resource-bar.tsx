import type { PlayerPrivateState } from "@/game/protocol/messages"
import { DevCardInventory } from "@/components/game-room/dev-card-inventory"
import { GamePanel } from "@/components/game/game-panel"
import { ResourceIcon } from "@/components/game/icons"
import { RESOURCES, type Resource, type ResourceHand } from "@/game/types"

type ResourceBarProps = {
	hand: ResourceHand
	devCards?: PlayerPrivateState["devCards"]
	hideZero?: boolean
	canPlayDevCard?: (card: PlayerPrivateState["devCards"][number]) => boolean
	confirmDevCardId?: string | null
	onDevCardClick?: (card: PlayerPrivateState["devCards"][number]) => void
	onDevCardConfirm?: () => void
	onDevCardCancel?: () => void
}

export function ResourceBar({
	hand,
	devCards = [],
	hideZero = false,
	canPlayDevCard,
	confirmDevCardId,
	onDevCardClick,
	onDevCardConfirm,
	onDevCardCancel,
}: ResourceBarProps) {
	const visibleResources = hideZero ? RESOURCES.filter(r => (hand[r] ?? 0) > 0) : RESOURCES

	return (
		<GamePanel variant="compact" className="flex min-h-12 flex-wrap items-center gap-3 px-3 py-2">
			{visibleResources.map((r: Resource) => (
				<ResourceIcon key={r} resource={r} count={hand[r] ?? 0} size={48} />
			))}
			{visibleResources.length === 0 && hideZero && devCards.length === 0 && (
				<span className="text-sm text-muted-foreground">No resources</span>
			)}
			<DevCardInventory
				devCards={devCards}
				iconSize={40}
				canPlay={canPlayDevCard}
				confirmCardId={confirmDevCardId}
				onCardClick={onDevCardClick}
				onConfirmPlay={onDevCardConfirm}
				onCancelPlay={onDevCardCancel}
			/>
		</GamePanel>
	)
}
