import type { BuildPlacementPolicy } from "@/frontend/components/board/build-placement-policy"
import type { PendingBuildConfirm } from "@/frontend/hooks/room-game-board-types"
import type { DevCardFlow } from "@/frontend/hooks/use-dev-card-flow"
import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState, PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { Piece } from "@/shared/game/types"
import type { UserId } from "@/shared/types/ids"
import { PlayingActionBar } from "@/frontend/components/game-room/playing/playing-controls"

type PlayingBottomDockProps = {
	publicState: GamePublicState
	privateState: PlayerPrivateState
	userId: UserId
	buildMode: Piece | null
	onBuildModeChange: (mode: Piece | null) => void
	placementPolicy: BuildPlacementPolicy
	sendAction: (action: GameAction) => void
	devCardFlow: DevCardFlow
	devCardFlowActive: boolean
	confirmDevCardId: string | null
	onDevCardClick: (card: PlayerPrivateState["devCards"][number]) => void
	onDevCardConfirm: () => void
	onDevCardCancel: () => void
	onDevCardBankPick: (resource: import("@/shared/game/types").Resource) => void
	onDevCardRemovePick: (resource: import("@/shared/game/types").Resource) => void
	onDevCardResourceConfirm: () => void
	pendingBuildConfirm: PendingBuildConfirm | null
	clearPendingBuildConfirm: () => void
}

/** Bottom dock entry point for the playing phase. */
export function PlayingBottomDock(props: PlayingBottomDockProps) {
	return <PlayingActionBar {...props} />
}
