import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import { motion } from "motion/react"
import { useRef } from "react"
import { DevCardInventory } from "@/frontend/components/game-room/dev-card-inventory"
import { ResourceIcon } from "@/frontend/components/game/icons"
import { useAnimationAnchor, useAnchorRegistry } from "@/frontend/game-animation/anchor-registry"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"

type ResourceDockProps = {
	hand: ResourceHand
	viewerUserId: string
	devCards?: PlayerPrivateState["devCards"]
	canPlayDevCard?: (card: PlayerPrivateState["devCards"][number]) => boolean
	confirmDevCardId?: string | null
	onDevCardClick?: (card: PlayerPrivateState["devCards"][number]) => void
	onDevCardConfirm?: () => void
	onDevCardCancel?: () => void
}

function ResourceSlot({
	userId,
	resource,
	count,
}: {
	userId: string
	resource: Resource
	count: number
}) {
	const ref = useRef<HTMLDivElement>(null)
	const { resourceSlotAnchorId } = useAnchorRegistry()
	useAnimationAnchor(resourceSlotAnchorId(userId, resource), ref)

	return (
		<motion.div
			ref={ref}
			key={`${resource}-${count}`}
			initial={{ scale: 0.85, opacity: 0.6 }}
			animate={{ scale: 1, opacity: 1 }}
			transition={{ type: "spring", stiffness: 400, damping: 24 }}
		>
			<ResourceIcon resource={resource} count={count} size={44} />
		</motion.div>
	)
}

/** Bottom-dock resource hand with animation anchor slots. */
export function ResourceDock({
	hand,
	viewerUserId,
	devCards = [],
	canPlayDevCard,
	confirmDevCardId,
	onDevCardClick,
	onDevCardConfirm,
	onDevCardCancel,
}: ResourceDockProps) {
	return (
		<div className="flex min-h-14 flex-wrap items-center justify-center gap-3 px-1 py-1">
			{RESOURCES.map((r: Resource) => (
				<ResourceSlot key={r} userId={viewerUserId} resource={r} count={hand[r] ?? 0} />
			))}
			<DevCardInventory
				devCards={devCards}
				iconSize={44}
				canPlay={canPlayDevCard}
				confirmCardId={confirmDevCardId}
				onCardClick={onDevCardClick}
				onConfirmPlay={onDevCardConfirm}
				onCancelPlay={onDevCardCancel}
			/>
		</div>
	)
}
