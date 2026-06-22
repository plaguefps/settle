import { useNavigate } from "@tanstack/react-router"
import { LogOut, RotateCcw } from "lucide-react"
import {
	areDialogAudioPreferencesAtDefault,
	isAudioPreferenceAtDefault,
	volumeFromSlider,
	volumeToPercent,
} from "@/frontend/audio/audio-preferences"
import { useAudioPreferences } from "@/frontend/audio/use-audio-preferences"
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@/frontend/components/ui/alert-dialog"
import { Button } from "@/frontend/components/ui/button"
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/frontend/components/ui/dialog"
import { Field, FieldGroup, FieldLegend } from "@/frontend/components/ui/field"
import { Label } from "@/frontend/components/ui/label"
import { Separator } from "@/frontend/components/ui/separator"
import { Slider } from "@/frontend/components/ui/slider"

type RoomMenuDialogProps = {
	open: boolean
	onOpenChange: (open: boolean) => void
}

type SettingResetButtonProps = {
	label: string
	disabled: boolean
	onReset: () => void
}

function SettingResetButton({ label, disabled, onReset }: SettingResetButtonProps) {
	return (
		<Button
			type="button"
			variant="ghost"
			size="icon-xs"
			disabled={disabled}
			aria-label={`Reset ${label} to default`}
			title={`Reset ${label} to default`}
			onClick={onReset}
		>
			<RotateCcw className="size-3" />
		</Button>
	)
}

/** Room menu modal: audio volumes and leave-room action. */
export function RoomMenuDialog({ open, onOpenChange }: RoomMenuDialogProps) {
	const navigate = useNavigate()
	const {
		preferences,
		setMasterVolume,
		setSfxVolume,
		resetMasterVolume,
		resetSfxVolume,
		resetDialogAudioPreferences,
	} = useAudioPreferences()

	const leaveRoom = () => {
		onOpenChange(false)
		void navigate({ to: "/" })
	}

	const masterAtDefault = isAudioPreferenceAtDefault(preferences, "masterVolume")
	const sfxAtDefault = isAudioPreferenceAtDefault(preferences, "sfxVolume")
	const allAtDefault = areDialogAudioPreferencesAtDefault(preferences)

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Settings</DialogTitle>
					<DialogDescription>Adjust audio levels or leave the room.</DialogDescription>
				</DialogHeader>

				<FieldGroup>
					<div className="flex items-center justify-between gap-2">
						<FieldLegend variant="label">Audio</FieldLegend>
						<AlertDialog>
							<AlertDialogTrigger
								render={
									<Button type="button" variant="destructive" size="xs" disabled={allAtDefault}>
										Reset all
									</Button>
								}
							/>
							<AlertDialogContent>
								<AlertDialogHeader>
									<AlertDialogTitle>Reset audio settings?</AlertDialogTitle>
									<AlertDialogDescription>
										Reset master volume and sound effects to their default values?
									</AlertDialogDescription>
								</AlertDialogHeader>
								<AlertDialogFooter>
									<AlertDialogCancel>Cancel</AlertDialogCancel>
									<AlertDialogAction variant="destructive" onClick={resetDialogAudioPreferences}>
										Reset all
									</AlertDialogAction>
								</AlertDialogFooter>
							</AlertDialogContent>
						</AlertDialog>
					</div>

					<Field>
						<div className="flex items-center justify-between gap-2">
							<div className="flex items-center gap-1">
								<Label htmlFor="master-volume">Master volume</Label>
								<SettingResetButton
									label="master volume"
									disabled={masterAtDefault}
									onReset={resetMasterVolume}
								/>
							</div>
							<span className="text-sm font-medium text-muted-foreground tabular-nums">
								{volumeToPercent(preferences.masterVolume)}%
							</span>
						</div>
						<Slider
							id="master-volume"
							min={0}
							max={100}
							step={1}
							value={[volumeToPercent(preferences.masterVolume)]}
							onValueChange={value => setMasterVolume(volumeFromSlider(value))}
						/>
					</Field>

					<Field>
						<div className="flex items-center justify-between gap-2">
							<div className="flex items-center gap-1">
								<Label htmlFor="sfx-volume">Sound effects</Label>
								<SettingResetButton
									label="sound effects"
									disabled={sfxAtDefault}
									onReset={resetSfxVolume}
								/>
							</div>
							<span className="text-sm font-medium text-muted-foreground tabular-nums">
								{volumeToPercent(preferences.sfxVolume)}%
							</span>
						</div>
						<Slider
							id="sfx-volume"
							min={0}
							max={100}
							step={1}
							value={[volumeToPercent(preferences.sfxVolume)]}
							onValueChange={value => setSfxVolume(volumeFromSlider(value))}
						/>
					</Field>
				</FieldGroup>

				<Separator />

				<Button type="button" variant="destructive" className="w-full" onClick={leaveRoom}>
					<LogOut />
					Leave Room
				</Button>
			</DialogContent>
		</Dialog>
	)
}
