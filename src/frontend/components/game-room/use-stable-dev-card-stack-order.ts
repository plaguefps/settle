import type { DevCardType } from "@/shared/game/types"
import { useRef } from "react"
import {
	type DevCardItem,
	syncDevCardStackOrder,
} from "@/frontend/components/game-room/dev-card-stack-order"

/** Stable dev card type order across draws and plays. */
export function useStableDevCardStackOrder(devCards: readonly DevCardItem[]) {
	const orderRef = useRef<DevCardType[]>([])
	const order = syncDevCardStackOrder(orderRef.current, devCards)
	orderRef.current = order
	return order
}
