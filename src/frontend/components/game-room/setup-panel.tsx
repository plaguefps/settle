import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { TurnPrompt } from "./turn-prompt"

type SetupPanelProps = {
	isMyTurn: boolean
	setupRound: number | null
	pendingRoad: boolean
	currentPlayerName?: string
	userId: string
}

/** UI for setup panel. */
export function SetupPanel({
	isMyTurn,
	setupRound,
	pendingRoad,
	currentPlayerName,
	userId,
}: SetupPanelProps) {
	return (
		<Card className="bg-card">
			<CardHeader className="py-3">
				<CardTitle className="text-sm">
					Setup {setupRound === 2 ? "(round 2)" : "(round 1)"}
				</CardTitle>
			</CardHeader>
			<CardContent className="space-y-2 pt-0">
				<div className="text-sm font-medium text-foreground">
					<TurnPrompt
						phase="setup"
						isMyTurn={isMyTurn}
						buildMode={null}
						pendingDiscard={false}
						canMoveRobber={false}
						hasRolled={false}
						setupPendingRoad={pendingRoad}
						setupIsMyTurn={isMyTurn}
						userId={userId}
						currentPlayerName={currentPlayerName}
					/>
				</div>
				{isMyTurn && (
					<p className="text-xs text-muted-foreground">
						{pendingRoad
							? "Click a highlighted edge to build your road."
							: "Click an intersection to build your settlement."}
					</p>
				)}
				{setupRound === 2 && isMyTurn && !pendingRoad && (
					<p className="text-xs text-muted-foreground">
						Round 2 goes in reverse order. You receive resources from adjacent hexes.
					</p>
				)}
			</CardContent>
		</Card>
	)
}
