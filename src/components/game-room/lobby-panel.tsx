import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"

type LobbyPanelProps = {
	isHost: boolean
	isPublic: boolean
	settings?: { boardMode: string; victoryPoints: number; turnTimerSeconds: number }
	meReady: boolean
	canStart: boolean
	onToggleReady: () => void
	onSetVisibility: (pub: boolean) => void
	onStart: () => void
	onUpdateSettings: (
		s: Partial<{ boardMode: "standard_spiral" | "random"; victoryPoints: number }>,
	) => void
}

export function LobbyPanel({
	isHost,
	isPublic,
	settings,
	meReady,
	canStart,
	onToggleReady,
	onSetVisibility,
	onStart,
	onUpdateSettings,
}: LobbyPanelProps) {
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
				>
					{meReady ? "Ready ✓" : "Ready up"}
				</Button>
				{isHost && (
					<>
						<Label className="flex cursor-pointer items-center gap-2 text-sm">
							<input
								type="checkbox"
								checked={isPublic}
								onChange={e => onSetVisibility(e.target.checked)}
								className="rounded"
							/>
							Public room
						</Label>
						<select
							value={settings?.boardMode ?? "standard_spiral"}
							onChange={e =>
								onUpdateSettings({ boardMode: e.target.value as "standard_spiral" | "random" })
							}
							className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
						>
							<option value="standard_spiral">Standard board</option>
							<option value="random">Random board</option>
						</select>
						<Button type="button" className="w-full" onClick={onStart} disabled={!canStart}>
							Start Game
						</Button>
						{!canStart && (
							<p className="text-xs text-muted-foreground">Need 2+ players, all ready</p>
						)}
					</>
				)}
			</CardContent>
		</Card>
	)
}
