import type { GameAction } from "@/game/protocol/messages"
import type { GamePublicState } from "@/game/state/game-schemas"
import type { StealTarget } from "@/game/rules/robber"
import { BankResourceBar } from "@/components/game-room/bank-resource-bar"
import { Button } from "@/components/ui/button"

type PlayingSidePanelProps = {
	publicState: GamePublicState
	userId: string
	canMoveRobber: boolean
	robberHexPick: number | null
	stealTargets: StealTarget[]
	onRobberHexPickChange: (hexId: number | null) => void
	sendAction: (action: GameAction) => void
	robberPrompt?: string
}

/** UI for playing side panel. */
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

	const handleClick = (stealFrom: string) => {
		if (robberHexPick === null) return
		sendAction({
			type: "move_robber",
			hexId: robberHexPick,
			stealFrom,
		})
		onRobberHexPickChange(null)
	}

	return (
		<>
			{canMoveRobber && robberHexPick !== null && stealTargets.length > 0 && (
				<div className="space-y-2 rounded-lg bg-card p-3">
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

			{canMoveRobber && robberHexPick === null && (
				<p className="px-1 text-xs text-amber-200">{robberPrompt}</p>
			)}

			{isMyTurn && publicState.pendingRobberMove && publicState.pendingDiscard.length > 0 && (
				<p className="px-1 text-xs text-amber-200">
					Waiting for players to discard before moving the robber…
				</p>
			)}

			<BankResourceBar stock={publicState.bankStock} />

			{publicState.winnerId && (
				<p className="py-2 text-center font-bold text-amber-300">
					{publicState.winnerId === userId ? "You win!" : "Game over"}
				</p>
			)}
		</>
	)
}
