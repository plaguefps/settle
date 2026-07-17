import { ActionHint } from "@/frontend/components/game-room/action-hint"
import { LobbyCardHeader } from "@/frontend/components/game-room/lobby-card-header"
import { useRoomActionFeedback } from "@/frontend/components/game-room/room-action-feedback-context"
import { Button } from "@/frontend/components/ui/button"
import { Card, CardContent, CardTitle } from "@/frontend/components/ui/card"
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

/** Ready-up, visibility, bots, and start controls for the room lobby. */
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
		<Card className="surface-glass shadow-none">
			<LobbyCardHeader centered>
				<CardTitle className="text-lg">Match controls</CardTitle>
			</LobbyCardHeader>
			<CardContent className="space-y-4 pt-5">
				<Button
					type="button"
					variant={meReady ? "default" : "secondary"}
					size="lg"
					className="w-full"
					onClick={onToggleReady}
					disabled={!connected}
				>
					{connected ? (meReady ? "Ready ✓" : "Ready up") : "Connecting…"}
				</Button>

				{isHost && (
					<>
						<div className="flex items-center gap-2 rounded-xl border border-border/70 bg-muted/40 px-3 py-2.5">
							<Checkbox
								id="public-room"
								checked={isPublic}
								onCheckedChange={checked => onSetVisibility(checked === true)}
							/>
							<div className="min-w-0">
								<Label htmlFor="public-room" className="cursor-pointer text-sm font-medium">
									Public room
								</Label>
								<p className="text-xs text-muted-foreground">
									Listed on the lobby for anyone to join
								</p>
							</div>
						</div>

						<div className="flex flex-col gap-2 sm:flex-row">
							<Button
								type="button"
								variant="outline"
								className="flex-1"
								onClick={onAddBot}
								disabled={!canAddBot}
							>
								Add CPU opponent
							</Button>
							<Button type="button" className="flex-1" onClick={onStart} disabled={!canStart}>
								Start Game
							</Button>
						</div>

						{!canStart && (
							<p className="text-xs text-muted-foreground">
								Need 2+ players and all human players ready before starting.
							</p>
						)}
					</>
				)}

				{!isHost && (
					<p className="text-xs text-muted-foreground">
						Waiting for the host to start once everyone is ready.
					</p>
				)}

				<ActionHint message={actionHint} />
			</CardContent>
		</Card>
	)
}
