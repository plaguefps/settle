import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { DevCardType, Resource } from "@/shared/game/types"
import type { DevCardId, UserId } from "@/shared/types/ids"
import { useCallback, useState, type Dispatch, type SetStateAction } from "react"
import { useOnChange, useWhenBecomesTrue } from "@/frontend/hooks/use-on-change"
import {
	canPlayKnightDevCardFromPublic,
	canPostRollActionFromPublic,
} from "@/shared/game/playing-turn-blockers"

/** Dev card flow. */
export type DevCardFlow =
	| { step: "idle" }
	| { step: "confirm"; cardId: DevCardId; cardType: DevCardType }
	| { step: "road_building"; cardId: DevCardId }
	| { step: "monopoly"; cardId: DevCardId; resources: Resource[] }
	| { step: "year_of_plenty"; cardId: DevCardId; resources: Resource[] }

/** True when dev card flow active. */
export function isDevCardFlowActive(flow: DevCardFlow): boolean {
	return flow.step !== "idle"
}

/** True when play dev card. */
export function canPlayDevCard(
	publicState: GamePublicState,
	userId: UserId,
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

type DevCardFlowScope = {
	/** Resets local flow when the active player changes. */
	turnKey?: string | undefined
	/** True when road-building UI should abort (server finished/cancelled the card). */
	roadBuildingStale?: boolean
}

/** React hook for dev card flow. */
export function useDevCardFlow(scope: DevCardFlowScope = {}) {
	const [flow, setFlow] = useState<DevCardFlow>({ step: "idle" })

	const resetFlow = useCallback(() => setFlow({ step: "idle" }), [])

	useOnChange(scope.turnKey, resetFlow)
	useWhenBecomesTrue(scope.roadBuildingStale ?? false, () => {
		setFlow(current => (current.step === "road_building" ? { step: "idle" } : current))
	})

	const startConfirm = useCallback((cardId: DevCardId, cardType: DevCardType) => {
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

type DevCardFlowControls = {
	flow: DevCardFlow
	setFlow: Dispatch<SetStateAction<DevCardFlow>>
	resetFlow: () => void
	confirmPlay: () => void
}

type UseDevCardActionsParams = DevCardFlowControls & {
	sendAction: (action: GameAction) => void
	publicState: GamePublicState | null
}

/** Send actions and bank picks for an active {@link DevCardFlow}. */
export function useDevCardActions({
	flow,
	setFlow,
	resetFlow,
	confirmPlay,
	sendAction,
	publicState,
}: UseDevCardActionsParams) {
	const handleDevCardBankPick = useCallback(
		(resource: Resource) => {
			setFlow(current => {
				if (current.step === "monopoly") {
					const next = current.resources[0] === resource ? [] : ([resource] as Resource[])
					return { ...current, resources: next }
				}
				if (current.step === "year_of_plenty") {
					if (!publicState) return current
					const picked = current.resources.filter(r => r === resource).length
					if ((publicState.bankStock[resource] ?? 0) <= picked) return current
					if (current.resources.length >= 2) return current
					return { ...current, resources: [...current.resources, resource] }
				}
				return current
			})
		},
		[publicState, setFlow],
	)

	const handleDevCardRemovePick = useCallback(
		(resource: Resource) => {
			setFlow(current => {
				if (current.step !== "monopoly" && current.step !== "year_of_plenty") return current
				const removeIdx = current.resources.lastIndexOf(resource)
				if (removeIdx < 0) return current
				const resources = [...current.resources]
				resources.splice(removeIdx, 1)
				return { ...current, resources }
			})
		},
		[setFlow],
	)

	const handleDevCardResourceConfirm = useCallback(() => {
		if (flow.step === "monopoly" && flow.resources[0]) {
			sendAction({
				type: "play_monopoly",
				cardId: flow.cardId,
				resource: flow.resources[0],
			})
			resetFlow()
		} else if (flow.step === "year_of_plenty" && flow.resources.length === 2) {
			sendAction({
				type: "play_year_of_plenty",
				cardId: flow.cardId,
				resources: [flow.resources[0]!, flow.resources[1]!],
			})
			resetFlow()
		}
	}, [flow, sendAction, resetFlow])

	const handleDevCardConfirm = useCallback(() => {
		if (flow.step === "confirm" && flow.cardType === "knight") {
			sendAction({ type: "activate_knight", cardId: flow.cardId })
			resetFlow()
			return
		}
		confirmPlay()
	}, [flow, sendAction, resetFlow, confirmPlay])

	return {
		handleDevCardBankPick,
		handleDevCardRemovePick,
		handleDevCardResourceConfirm,
		handleDevCardConfirm,
	}
}
