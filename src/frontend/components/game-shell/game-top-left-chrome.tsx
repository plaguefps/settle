import type { GameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { BarChart3 } from "lucide-react"
import { useState } from "react"
import { GameAnalyticsContent } from "@/frontend/components/game-room/analytics/game-analytics-content"
import { AudioMuteButton } from "@/frontend/components/game-shell/audio-mute-button"
import { Button } from "@/frontend/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/frontend/components/ui/dialog"
import { cn } from "@/shared/lib/utils"

type GameTopLeftChromeProps = {
	publicState: GamePublicState | null
	viewerUserId: string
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
			<Dialog open={analyticsOpen} onOpenChange={setAnalyticsOpen}>
				<DialogContent className="flex max-h-[90vh] max-w-3xl flex-col gap-4 overflow-hidden sm:max-w-3xl">
					<DialogHeader>
						<DialogTitle>Game analytics</DialogTitle>
					</DialogHeader>
					{analytics && publicState ? (
						<GameAnalyticsContent
							publicState={publicState}
							viewerUserId={viewerUserId}
							analytics={analytics}
						/>
					) : null}
				</DialogContent>
			</Dialog>
		</>
	)
}
