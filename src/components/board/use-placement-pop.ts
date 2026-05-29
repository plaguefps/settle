import type { GamePublicState } from "@/game/protocol/messages"
import { useEffect, useRef } from "react"
import { PlacementPopController } from "@/components/board/placement-pop-controller"

export function usePlacementPopController(
	gameState: GamePublicState | null,
): PlacementPopController {
	const controllerRef = useRef<PlacementPopController | null>(null)
	if (!controllerRef.current) controllerRef.current = new PlacementPopController()

	useEffect(() => {
		controllerRef.current!.syncGameState(gameState)
	}, [gameState])

	return controllerRef.current
}
