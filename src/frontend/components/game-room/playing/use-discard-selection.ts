import type { Resource, ResourceHand } from "@/shared/game/types"
import { useCallback, useEffect, useState } from "react"
import { resourceCount } from "@/shared/game/core/state-types"
import { emptyHand } from "@/shared/game/types"

/** Discard pile selection for the robber/discard phase. */
export function useDiscardSelection(
	pendingDiscard: boolean,
	hand: ResourceHand,
	discardRequired: number,
) {
	const [discardSelection, setDiscardSelection] = useState<ResourceHand>(() => emptyHand())
	const discardSelectedTotal = resourceCount(discardSelection)

	useEffect(() => {
		if (pendingDiscard) setDiscardSelection(emptyHand())
	}, [pendingDiscard])

	const moveToDiscard = useCallback(
		(resource: Resource) => {
			setDiscardSelection(prev => {
				const current = prev[resource] ?? 0
				const inHand = hand[resource]
				if (current >= inHand || discardSelectedTotal >= discardRequired) return prev
				return { ...prev, [resource]: current + 1 }
			})
		},
		[hand, discardRequired, discardSelectedTotal],
	)

	const moveToHand = useCallback((resource: Resource) => {
		setDiscardSelection(prev => {
			const current = prev[resource] ?? 0
			if (current <= 0) return prev
			return { ...prev, [resource]: current - 1 }
		})
	}, [])

	return {
		discardSelection,
		discardSelectedTotal,
		moveToDiscard,
		moveToHand,
	}
}
