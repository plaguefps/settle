import { Volume2, VolumeX } from "lucide-react"
import { useAudio } from "@/frontend/audio/audio-context"
import { Button } from "@/frontend/components/ui/button"
import { cn } from "@/shared/lib/utils"

const gameChromeButtonClass =
	"game-chrome-surface text-game-chrome-foreground hover:bg-game-chrome hover:brightness-110"

/** Master mute toggle for in-game audio chrome. */
export function AudioMuteButton({ className }: { className?: string }) {
	const { preferences, setMasterMuted } = useAudio()
	const masterMuted = preferences.masterMuted

	return (
		<Button
			type="button"
			variant="ghost"
			size="icon-sm"
			className={cn(gameChromeButtonClass, className)}
			aria-label={masterMuted ? "Unmute audio" : "Mute audio"}
			aria-pressed={masterMuted}
			onClick={() => setMasterMuted(!masterMuted)}
		>
			{masterMuted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
		</Button>
	)
}
