import type { PlayerPrivateState } from "@/shared/game/protocol/state/game"
import type { Piece } from "@/shared/game/types"
import type { UserId } from "@/shared/types/ids"
import { BuildActionButtons } from "@/frontend/components/game-room/build-action-buttons"
import { ResourceDock } from "@/frontend/components/game-shell/resource-dock"
import { useDisplayHandContext } from "@/frontend/game-animation/display-hand-context"

type SetupBottomDockProps = {
	userId: UserId
	productionStock: PlayerPrivateState["productionStock"]
	isMyTurn: boolean
	pendingRoad: boolean
}

/** Setup-phase dock: piece stock and resource hand, with the current placement step highlighted. */
export function SetupBottomDock({
	userId,
	productionStock,
	isMyTurn,
	pendingRoad,
}: SetupBottomDockProps) {
	const { displayHand } = useDisplayHandContext()
	const buildMode: Piece | null = isMyTurn ? (pendingRoad ? "road" : "settlement") : null

	return (
		<div className="flex w-full flex-col gap-2">
			<div className="relative min-h-14 w-full">
				<div className="absolute bottom-0 left-1/2 z-10 -translate-x-1/2">
					<div className="flex flex-col items-center gap-1">
						<BuildActionButtons
							buildMode={buildMode}
							onBuildModeChange={() => {}}
							stock={productionStock}
							showRoad={productionStock.roads > 0}
							showSettlement={productionStock.settlements > 0}
							showCity={false}
							showDevCard={false}
							canBuildRoad={isMyTurn && pendingRoad}
							canBuildSettlement={isMyTurn && !pendingRoad}
							canBuildCity={false}
							canBuyDevCard={false}
							devCardsInBank={0}
							devCardFlowActive={false}
							onBuyDevCard={() => {}}
						/>
						<ResourceDock hand={displayHand} viewerUserId={userId} />
					</div>
				</div>
			</div>
		</div>
	)
}
