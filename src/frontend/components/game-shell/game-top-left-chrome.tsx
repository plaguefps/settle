import type { GameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { BarChart3 } from "lucide-react"
import { useState } from "react"
import { AnalyticsDialog } from "@/frontend/components/game-room/analytics/analytics-dialog"
import { GameAnalyticsContent } from "@/frontend/components/game-room/analytics/game-analytics-content"
import { RoomMenuButton } from "@/frontend/components/game-room/room-menu-button"
import { AudioMuteButton } from "@/frontend/components/game-shell/audio-mute-button"
import { Button } from "@/frontend/components/ui/button"
import { cn } from "@/shared/lib/utils"

type GameTopLeftChromeProps = {
	publicState: GamePublicState | null
	viewerUserId: UserId
	analytics: GameAnalytics | null
}

/** Top-left overlay controls: audio mute and analytics. */
export function GameTopLeftChrome({
	publicState,
	viewerUserId,
	analytics,
}: GameTopLeftChromeProps) {
	const [analyticsOpen, setAnalyticsOpen] = useState(false)

	return (
		<>
			<div className="flex flex-col gap-2">
				<AudioMuteButton />
				<RoomMenuButton
					className={cn(
						"border border-white/15 bg-black/35 text-primary-foreground hover:bg-black/50 hover:text-primary-foreground",
					)}
				/>
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					className={cn(
						"border border-white/15 bg-black/35 text-primary-foreground hover:bg-black/50 hover:text-primary-foreground",
					)}
					aria-label="Open game analytics"
					onClick={() => setAnalyticsOpen(true)}
				>
					<BarChart3 className="size-4" />
				</Button>
			</div>
			<AnalyticsDialog open={analyticsOpen} onOpenChange={setAnalyticsOpen} title="Game analytics">
				{analytics && publicState ? (
					<GameAnalyticsContent
						publicState={publicState}
						viewerUserId={viewerUserId}
						analytics={analytics}
					/>
				) : null}
			</AnalyticsDialog>
		</>
	)
}
