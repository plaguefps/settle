import type { GamePublicState, PlayerPrivateState } from "@/game/protocol/messages"
import type { DevCardType, Resource } from "@/game/types"
import { useCallback, useState } from "react"
import {
	canPlayKnightDevCardFromPublic,
	canPostRollActionFromPublic,
} from "@/game/playing-turn-blockers"

/** Dev card flow. */
export type DevCardFlow =
	| { step: "idle" }
	| { step: "confirm"; cardId: string; cardType: DevCardType }
	| { step: "road_building"; cardId: string }
	| { step: "monopoly"; cardId: string; resources: Resource[] }
	| { step: "year_of_plenty"; cardId: string; resources: Resource[] }

/** True when dev card flow active. */
export function isDevCardFlowActive(flow: DevCardFlow): boolean {
	return flow.step !== "idle"
}

/** True when play dev card. */
export function canPlayDevCard(
	publicState: GamePublicState,
	userId: string,
	card: PlayerPrivateState["devCards"][number],
	inFlow: boolean,
): boolean {
	if (inFlow) return false
	if (card.type === "victory_point") return false
	if (!card.playable) return false
	if (publicState.devCardPlayedThisTurn) return false

	if (card.type === "knight") {
		return canPlayKnightDevCardFromPublic(publicState, userId)
	}

	return canPostRollActionFromPublic(publicState, userId)
}

/** React hook for dev card flow. */
export function useDevCardFlow() {
	const [flow, setFlow] = useState<DevCardFlow>({ step: "idle" })

	const resetFlow = useCallback(() => setFlow({ step: "idle" }), [])

	const startConfirm = useCallback((cardId: string, cardType: DevCardType) => {
		setFlow({ step: "confirm", cardId, cardType })
	}, [])

	const confirmPlay = useCallback(() => {
		setFlow(current => {
			if (current.step !== "confirm") return current
			const { cardId, cardType } = current
			switch (cardType) {
				case "road_building":
					return { step: "road_building", cardId }
				case "monopoly":
					return { step: "monopoly", cardId, resources: [] }
				case "year_of_plenty":
					return { step: "year_of_plenty", cardId, resources: [] }
				default:
					return { step: "idle" }
			}
		})
	}, [])

	return { flow, setFlow, resetFlow, startConfirm, confirmPlay }
}
