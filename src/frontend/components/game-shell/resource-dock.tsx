import type { UserId } from "@/shared/types/ids"
import { useRef } from "react"
import { ResourceIcon } from "@/frontend/components/game/icons"
import { useAnimationAnchor, useAnchorRegistry } from "@/frontend/game-animation/anchor-registry"
import { RESOURCES, type Resource, type ResourceHand } from "@/shared/game/types"

type ResourceDockProps = {
	hand: ResourceHand
	viewerUserId: UserId
}

function ResourceSlot({
	userId,
	resource,
	count,
}: {
	userId: UserId
	resource: Resource
	count: number
}) {
	const ref = useRef<HTMLDivElement>(null)
	const { resourceSlotAnchorId } = useAnchorRegistry()
	useAnimationAnchor(resourceSlotAnchorId(userId, resource), ref)

	return (
		<div
			ref={ref}
			key={`${resource}-${count}`}
			className="animate-in duration-200 zoom-in-95 fade-in"
		>
			<ResourceIcon resource={resource} count={count} size={44} />
		</div>
	)
}

/** Bottom-dock resource hand with animation anchor slots. */
export function ResourceDock({ hand, viewerUserId }: ResourceDockProps) {
	return (
		<div className="flex min-h-14 flex-wrap items-center justify-center gap-3 px-1 py-1">
			{RESOURCES.map((r: Resource) => (
				<ResourceSlot key={r} userId={viewerUserId} resource={r} count={hand[r] ?? 0} />
			))}
		</div>
	)
}
