import type { DevCardType } from "@/shared/game/types"
import {
	type DevCardItem,
	syncDevCardStackOrder,
} from "@/frontend/components/game-room/dev-card-stack-order"
import { useSyncedDerivedState } from "@/frontend/hooks/use-on-change"

function devCardOrderEqual(a: readonly DevCardType[], b: readonly DevCardType[]): boolean {
	return a.length === b.length && a.every((type, index) => type === b[index])
}

/** Stable dev card type order across draws and plays. */
export function useStableDevCardStackOrder(devCards: readonly DevCardItem[]) {
	return useSyncedDerivedState(
		order => syncDevCardStackOrder(order, devCards),
		[] as DevCardType[],
		devCardOrderEqual,
	)
}
