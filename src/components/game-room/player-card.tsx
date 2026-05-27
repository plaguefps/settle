import { GamePanel } from "@/components/game/game-panel"
import {
	DevCardIcon,
	LargestArmyIcon,
	LongestRoadIcon,
	MysteryCardIcon,
} from "@/components/game/icons"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { PlayerAvatar } from "./player-avatar"

function formatVictoryPoints(publicVp: number, trueVp?: number): string {
	if (trueVp !== undefined && trueVp > publicVp) return `${publicVp} (${trueVp})`
	return String(publicVp)
}

type PlayerCardProps = {
	displayName: string
	color: string
	victoryPoints: number
	trueVictoryPoints?: number
	resourceCount: number
	devCardCount: number
	longestRoad: number
	knightsPlayed: number
	hasLongestRoad: boolean
	hasLargestArmy: boolean
	isActive?: boolean
	disconnected?: boolean
	compact?: boolean
}

export function PlayerCard({
	displayName,
	color,
	victoryPoints,
	trueVictoryPoints,
	resourceCount,
	devCardCount,
	longestRoad,
	knightsPlayed,
	hasLongestRoad,
	hasLargestArmy,
	isActive = false,
	disconnected = false,
	compact = false,
}: PlayerCardProps) {
	const initial = displayName.charAt(0).toUpperCase()
	const vpLabel = formatVictoryPoints(victoryPoints, trueVictoryPoints)

	if (compact) {
		return (
			<GamePanel
				variant="compact"
				className={cn(
					"transition-shadow duration-300",
					isActive && "animate-player-active-pulse border-game-gold",
				)}
			>
				<div className="flex items-center gap-3 p-3">
					<PlayerAvatar color={color} initial={initial} size={48} />
					<div>
						<p className="font-game-display text-sm font-semibold">
							{displayName}
						</p>
						<p className="text-xs text-muted-foreground">{vpLabel} VP</p>
					</div>
					<div className="ml-auto flex gap-2 text-xs text-muted-foreground">
						<span className="flex items-center gap-1" title="Resource cards">
							<MysteryCardIcon size={18} /> {resourceCount}
						</span>
						<span className="flex items-center gap-1" title="Dev cards">
							<DevCardIcon size={14} className="inline" /> {devCardCount}
						</span>
					</div>
				</div>
			</GamePanel>
		)
	}

	return (
		<GamePanel
			variant="elevated"
			className={cn(
				"border-l-4 transition-shadow duration-300",
				disconnected && "opacity-60",
				isActive && "animate-player-active-pulse",
			)}
			style={{ borderLeftColor: color }}
		>
			<div className="flex items-center gap-3 p-3">
				<div className="relative shrink-0">
					<PlayerAvatar
						color={color}
						initial={initial}
						size={44}
						className={cn(disconnected && "grayscale")}
					/>
					<Badge className="absolute -bottom-1 left-1/2 h-5 min-w-5 -translate-x-1/2 border-game-gold-muted/50 bg-primary px-1 font-game-display text-[10px]">
						{vpLabel}
					</Badge>
				</div>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2">
						<p className="truncate font-game-display text-sm font-semibold" style={{ color }}>
							{displayName}
						</p>
						{disconnected && (
							<Badge variant="outline" className="shrink-0 text-[10px] text-muted-foreground">
								Disconnected
							</Badge>
						)}
					</div>
					<div className="mt-1 flex items-center gap-2">
						<div
							className="flex items-center gap-1 text-xs text-muted-foreground"
							title="Resource cards"
						>
							<MysteryCardIcon size={20} />
							{resourceCount}
						</div>
						<div
							className="flex items-center gap-1 text-xs text-muted-foreground"
							title="Development cards"
						>
							<DevCardIcon size={16} />
							{devCardCount}
						</div>
					</div>
				</div>
				<div className="flex shrink-0 flex-col gap-1">
					<div
						className={cn(
							"flex items-center gap-1 text-xs",
							hasLongestRoad ? "font-medium text-foreground" : "text-muted-foreground/60",
						)}
						title="Longest road"
					>
						<LongestRoadIcon size={14} />
						{longestRoad}
					</div>
					<div
						className={cn(
							"flex items-center gap-1 text-xs",
							hasLargestArmy ? "font-medium text-foreground" : "text-muted-foreground/60",
						)}
						title="Largest army"
					>
						<LargestArmyIcon size={14} />
						{knightsPlayed}
					</div>
				</div>
			</div>
		</GamePanel>
	)
}
