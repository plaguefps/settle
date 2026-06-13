import { Volume2, VolumeX } from "lucide-react"
import { useAudio } from "@/frontend/audio/audio-context"
import { Button } from "@/frontend/components/ui/button"
import { cn } from "@/shared/lib/utils"

/** Master mute toggle for in-game audio chrome. */
export function AudioMuteButton({ className }: { className?: string }) {
	const { preferences, setMasterMuted } = useAudio()
	const masterMuted = preferences.masterMuted

	return (
		<Button
			type="button"
			variant="ghost"
			size="icon-sm"
			className={cn(
				"border border-white/15 bg-black/35 text-primary-foreground hover:bg-black/50 hover:text-primary-foreground",
				className,
			)}
			aria-label={masterMuted ? "Unmute audio" : "Mute audio"}
			aria-pressed={masterMuted}
			onClick={() => setMasterMuted(!masterMuted)}
		>
			{masterMuted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
		</Button>
	)
}
