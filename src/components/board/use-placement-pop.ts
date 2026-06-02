import type { GamePublicState } from "@/game/state/game-schemas"
import { useLayoutEffect, useRef } from "react"
import { PlacementPopController } from "@/components/board/placement-pop-controller"

/** React hook for placement pop controller. */
export function usePlacementPopController(
	gameState: GamePublicState | null,
): PlacementPopController {
	const controllerRef = useRef<PlacementPopController | null>(null)
	if (!controllerRef.current) controllerRef.current = new PlacementPopController()

	// Run before paint effects so the renderer sees animating keys on the first frame.
	useLayoutEffect(() => {
		controllerRef.current!.syncGameState(gameState)
	}, [gameState])

	return controllerRef.current
}
