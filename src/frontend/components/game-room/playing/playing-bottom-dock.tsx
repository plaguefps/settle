import type { DevCardFlow } from "@/frontend/hooks/use-dev-card-flow"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { Piece, Resource, ResourceHand } from "@/shared/game/types"
import { PlayingActionBar } from "@/frontend/components/game-room/playing/playing-controls"
import { useDisplayHand } from "@/frontend/game-animation/display-hand-context"

type PlayingBottomDockProps = {
	publicState: GamePublicState
	privateState: PlayerPrivateState
	userId: string
	canBuild: boolean
	buildMode: Piece | null
	onBuildModeChange: (mode: Piece | null) => void
	serverHand: ResourceHand
	sendAction: (action: GameAction) => void
	devCardFlow: DevCardFlow
	devCardFlowActive: boolean
	confirmDevCardId: string | null
	onDevCardClick: (card: PlayerPrivateState["devCards"][number]) => void
	onDevCardConfirm: () => void
	onDevCardCancel: () => void
	onDevCardBankPick: (resource: Resource) => void
	onDevCardRemovePick: (resource: Resource) => void
	onDevCardResourceConfirm: () => void
}

/** Bottom dock entry point for the playing phase. */
export function PlayingBottomDock({ serverHand, ...props }: PlayingBottomDockProps) {
	const displayHand = useDisplayHand(serverHand)

	return <PlayingActionBar {...props} hand={serverHand} displayHand={displayHand} />
}
