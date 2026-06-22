import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { useLayoutEffect, useState } from "react"
import { PlacementPopController } from "@/frontend/components/board/placement-pop-controller"

/** React hook for placement pop controller. */
export function usePlacementPopController(
	gameState: GamePublicState | null,
): PlacementPopController {
	const [controller] = useState(() => new PlacementPopController())

	// Run before paint effects so the renderer sees animating keys on the first frame.
	useLayoutEffect(() => {
		controller.syncGameState(gameState)
	}, [controller, gameState])

	return controller
}
