import type { GameAction } from "@/shared/game/protocol"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { StealTarget } from "@/shared/game/rules/robber"
import type { UserId } from "@/shared/types/ids"
import { Button } from "@/frontend/components/ui/button"

type PlayingSidePanelProps = {
	publicState: GamePublicState
	userId: UserId
	canMoveRobber: boolean
	robberHexPick: number | null
	stealTargets: StealTarget[]
	onRobberHexPickChange: (hexId: number | null) => void
	sendAction: (action: GameAction) => void
	robberPrompt?: string
}

/** Floating robber prompts and steal targets during play. */
export function PlayingSidePanel({
	publicState,
	userId,
	canMoveRobber,
	robberHexPick,
	stealTargets,
	onRobberHexPickChange,
	sendAction,
	robberPrompt = "Move the robber — click a hex on the board",
}: PlayingSidePanelProps) {
	const isMyTurn = publicState.currentPlayerId === userId

	const handleClick = (stealFrom: UserId) => {
		if (robberHexPick === null) return
		sendAction({
			type: "move_robber",
			hexId: robberHexPick,
			stealFrom,
		})
		onRobberHexPickChange(null)
	}

	const showStealTargets = canMoveRobber && robberHexPick !== null && stealTargets.length > 0
	const showRobberPrompt = canMoveRobber && robberHexPick === null
	const showDiscardWait =
		isMyTurn && publicState.pendingRobberMove && publicState.pendingDiscard.length > 0

	if (!showStealTargets && !showRobberPrompt && !showDiscardWait) {
		return null
	}

	return (
		<>
			{showStealTargets && (
				<div className="game-chrome-surface space-y-2 rounded-xl p-3">
					<p className="text-xs font-medium text-muted-foreground">Steal from:</p>
					{stealTargets.map(target => (
						<Button
							key={target.userId}
							type="button"
							variant="destructive"
							size="sm"
							className="w-full"
							onClick={() => handleClick(target.userId)}
						>
							{target.displayName}
						</Button>
					))}
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="w-full"
						onClick={() => onRobberHexPickChange(null)}
					>
						Cancel
					</Button>
				</div>
			)}

			{showRobberPrompt && (
				<p className="game-chrome-surface rounded-xl px-3 py-2 text-xs text-warning">
					{robberPrompt}
				</p>
			)}

			{showDiscardWait && (
				<p className="game-chrome-surface rounded-xl px-3 py-2 text-xs text-warning">
					Waiting for players to discard before moving the robber…
				</p>
			)}
		</>
	)
}
