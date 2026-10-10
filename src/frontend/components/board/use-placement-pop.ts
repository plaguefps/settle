import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { useLayoutEffect, useState } from "react"
import { PlacementPopController } from "@/frontend/components/board/placement-pop-controller"

export function usePlacementPopController(
	gameState: GamePublicState | null,
): PlacementPopController {
	const [controller] = useState(() => new PlacementPopController())

	useLayoutEffect(() => {
		controller.syncGameState(gameState)
	}, [controller, gameState])

	return controller
}
