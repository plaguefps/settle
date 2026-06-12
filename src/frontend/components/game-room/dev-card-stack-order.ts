import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { DevCardType } from "@/shared/game/types"

export type DevCardItem = PlayerPrivateState["devCards"][number]

export type DevCardStack = {
	type: DevCardType
	cards: DevCardItem[]
}

/** Keep stack order stable; drop types only when the hand has none left. */
export function syncDevCardStackOrder(
	prevOrder: readonly DevCardType[],
	devCards: readonly DevCardItem[],
): DevCardType[] {
	const typesPresent = new Set(devCards.map(card => card.type))
	const next = prevOrder.filter(type => typesPresent.has(type))

	for (const card of devCards) {
		if (!next.includes(card.type)) next.push(card.type)
	}

	return next
}

export function groupDevCardsByType(
	devCards: readonly DevCardItem[],
	typeOrder: readonly DevCardType[],
): DevCardStack[] {
	const groups = new Map<DevCardType, DevCardItem[]>()

	for (const card of devCards) {
		const stack = groups.get(card.type) ?? []
		stack.push(card)
		groups.set(card.type, stack)
	}

	return typeOrder
		.filter(type => groups.has(type))
		.map(type => ({ type, cards: groups.get(type)! }))
}
