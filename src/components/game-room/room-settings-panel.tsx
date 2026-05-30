import type { RoomSettings } from "@/game/protocol/messages"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { clampRoomSettingsPatch } from "@/game/state/room-settings"
import {
	MAX_TURN_TIMER_SECONDS,
	MAX_VP_TO_WIN,
	MIN_TURN_TIMER_SECONDS,
	MIN_VP_TO_WIN,
} from "@/game/types"

type RoomSettingsPanelProps = {
	settings: RoomSettings
	isHost: boolean
	onUpdate: (settings: Partial<RoomSettings>) => void
}

/** Host-editable match options shown in the pre-game lobby. */
export function RoomSettingsPanel({ settings, isHost, onUpdate }: RoomSettingsPanelProps) {
	const applyPatch = (patch: Partial<RoomSettings>) => {
		const clamped = clampRoomSettingsPatch(settings, patch)
		if (Object.keys(clamped).length > 0) onUpdate(clamped)
	}

	return (
		<Card className="bg-card">
			<CardHeader className="py-3">
				<CardTitle className="text-sm">Game settings</CardTitle>
			</CardHeader>
			<CardContent className="space-y-4 pt-0">
				<div className="space-y-2">
					<Label htmlFor="vp-target" className="text-sm">
						Victory points to win
					</Label>
					{isHost ? (
						<input
							id="vp-target"
							type="number"
							min={MIN_VP_TO_WIN}
							max={MAX_VP_TO_WIN}
							value={settings.victoryPoints}
							onChange={e => applyPatch({ victoryPoints: Number.parseInt(e.target.value, 10) })}
							className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					) : (
						<p className="text-sm text-muted-foreground">{settings.victoryPoints}</p>
					)}
				</div>
				<div className="space-y-2">
					<Label htmlFor="turn-timer" className="text-sm">
						Turn timer ({MIN_TURN_TIMER_SECONDS}–{MAX_TURN_TIMER_SECONDS} seconds)
					</Label>
					{isHost ? (
						<input
							id="turn-timer"
							type="number"
							min={MIN_TURN_TIMER_SECONDS}
							max={MAX_TURN_TIMER_SECONDS}
							step={15}
							value={settings.turnTimerSeconds}
							onChange={e => applyPatch({ turnTimerSeconds: Number.parseInt(e.target.value, 10) })}
							className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
						/>
					) : (
						<p className="text-sm text-muted-foreground">{settings.turnTimerSeconds}s</p>
					)}
				</div>
			</CardContent>
		</Card>
	)
}
