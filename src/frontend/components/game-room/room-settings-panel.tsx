import type { RoomSettings } from "@/shared/game/protocol/state/settings"
import { LobbyCardHeader } from "@/frontend/components/game-room/lobby-card-header"
import { Card, CardContent, CardTitle } from "@/frontend/components/ui/card"
import { Label } from "@/frontend/components/ui/label"
import { Slider } from "@/frontend/components/ui/slider"
import {
	MAX_TURN_TIMER_SECONDS,
	MAX_VP_TO_WIN,
	MIN_TURN_TIMER_SECONDS,
	MIN_VP_TO_WIN,
} from "@/shared/game/types"

type RoomSettingsPanelProps = {
	settings: RoomSettings
	isHost: boolean
	onUpdate: (settings: Partial<RoomSettings>) => void
}

/** Host-editable match options shown in the pre-game lobby. */
export function RoomSettingsPanel({ settings, isHost, onUpdate }: RoomSettingsPanelProps) {
	return (
		<Card className="surface-glass shadow-none">
			<LobbyCardHeader centered>
				<CardTitle className="text-lg">Game settings</CardTitle>
				{!isHost && (
					<p className="text-sm text-muted-foreground">Only the host can change these options.</p>
				)}
			</LobbyCardHeader>
			<CardContent className="space-y-6 pt-5">
				<div className="space-y-3">
					<div className="flex items-center justify-between gap-2">
						<Label htmlFor="vp-target" className="text-sm">
							Victory points to win
						</Label>
						<span
							id="vp-target"
							className="rounded-md bg-primary/10 px-2 py-0.5 text-sm font-semibold text-primary tabular-nums"
						>
							{settings.victoryPoints}
						</span>
					</div>
					{isHost ? (
						<Slider
							aria-labelledby="vp-target"
							min={MIN_VP_TO_WIN}
							max={MAX_VP_TO_WIN}
							step={1}
							value={[settings.victoryPoints]}
							onValueChange={value => {
								const victoryPoints = Array.isArray(value) ? value[0] : value
								if (victoryPoints !== undefined) onUpdate({ victoryPoints })
							}}
						/>
					) : (
						<p className="text-sm text-muted-foreground">{settings.victoryPoints} points</p>
					)}
				</div>
				<div className="space-y-3">
					<div className="flex items-center justify-between gap-2">
						<Label htmlFor="turn-timer" className="text-sm">
							Turn timer
						</Label>
						<span
							id="turn-timer"
							className="rounded-md bg-muted px-2 py-0.5 text-sm font-semibold tabular-nums"
						>
							{settings.turnTimerSeconds}s
						</span>
					</div>
					{isHost ? (
						<>
							<Slider
								aria-labelledby="turn-timer"
								min={MIN_TURN_TIMER_SECONDS}
								max={MAX_TURN_TIMER_SECONDS}
								step={15}
								value={[settings.turnTimerSeconds]}
								onValueChange={value => {
									const turnTimerSeconds = Array.isArray(value) ? value[0] : value
									if (turnTimerSeconds !== undefined) onUpdate({ turnTimerSeconds })
								}}
							/>
							<p className="text-xs text-muted-foreground">
								{MIN_TURN_TIMER_SECONDS}–{MAX_TURN_TIMER_SECONDS} seconds per turn
							</p>
						</>
					) : (
						<p className="text-sm text-muted-foreground">{settings.turnTimerSeconds}s per turn</p>
					)}
				</div>
			</CardContent>
		</Card>
	)
}
