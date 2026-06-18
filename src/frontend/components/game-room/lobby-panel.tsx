import { ActionHint } from "@/frontend/components/game-room/action-hint"
import { useRoomActionFeedback } from "@/frontend/components/game-room/room-action-feedback-context"
import { Button } from "@/frontend/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { Checkbox } from "@/frontend/components/ui/checkbox"
import { Label } from "@/frontend/components/ui/label"

type LobbyPanelProps = {
	isHost: boolean
	isPublic: boolean
	meReady: boolean
	canStart: boolean
	canAddBot: boolean
	connected: boolean
	onToggleReady: () => void
	onSetVisibility: (pub: boolean) => void
	onAddBot: () => void
	onStart: () => void
}

/** UI for lobby panel. */
export function LobbyPanel({
	isHost,
	isPublic,
	meReady,
	canStart,
	canAddBot,
	connected,
	onToggleReady,
	onSetVisibility,
	onAddBot,
	onStart,
}: LobbyPanelProps) {
	const { actionHint } = useRoomActionFeedback()

	return (
		<Card className="bg-card">
			<CardHeader className="py-3">
				<CardTitle className="text-sm">Lobby</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3 pt-0">
				<Button
					type="button"
					variant={meReady ? "default" : "secondary"}
					className="w-full"
					onClick={onToggleReady}
					disabled={!connected}
				>
					{connected ? (meReady ? "Ready ✓" : "Ready up") : "Connecting…"}
				</Button>
				{isHost && (
					<>
						<div className="flex items-center gap-2">
							<Checkbox
								id="public-room"
								checked={isPublic}
								onCheckedChange={checked => onSetVisibility(checked === true)}
							/>
							<Label htmlFor="public-room" className="cursor-pointer text-sm">
								Public room
							</Label>
						</div>
						<Button
							type="button"
							variant="secondary"
							className="w-full"
							onClick={onAddBot}
							disabled={!canAddBot}
						>
							Add CPU opponent
						</Button>
						<Button type="button" className="w-full" onClick={onStart} disabled={!canStart}>
							Start Game
						</Button>
						{!canStart && (
							<p className="text-xs text-muted-foreground">
								Need 2+ players and all human players ready
							</p>
						)}
					</>
				)}
				<ActionHint message={actionHint} />
			</CardContent>
		</Card>
	)
}
