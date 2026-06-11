import type { RoomSettings } from "@/shared/game/protocol/state/settings"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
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
		<Card className="bg-card">
			<CardHeader className="py-3">
				<CardTitle className="text-sm">Game settings</CardTitle>
			</CardHeader>
			<CardContent className="space-y-4 pt-0">
				<div className="space-y-2">
					<div className="flex items-center justify-between gap-2">
						<Label htmlFor="vp-target" className="text-sm">
							Victory points to win
						</Label>
						<span id="vp-target" className="text-sm font-medium tabular-nums">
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
						<p className="text-sm text-muted-foreground">{settings.victoryPoints}</p>
					)}
				</div>
				<div className="space-y-2">
					<div className="flex items-center justify-between gap-2">
						<Label htmlFor="turn-timer" className="text-sm">
							Turn timer ({MIN_TURN_TIMER_SECONDS}–{MAX_TURN_TIMER_SECONDS} seconds)
						</Label>
						<span id="turn-timer" className="text-sm font-medium tabular-nums">
							{settings.turnTimerSeconds}s
						</span>
					</div>
					{isHost ? (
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
					) : (
						<p className="text-sm text-muted-foreground">{settings.turnTimerSeconds}s</p>
					)}
				</div>
			</CardContent>
		</Card>
	)
}
