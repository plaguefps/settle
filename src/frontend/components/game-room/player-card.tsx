import { DevCardIcon, LargestArmyIcon, LongestRoadIcon } from "@/frontend/components/game/icons"
import { Badge } from "@/frontend/components/ui/badge"
import { Card, CardContent } from "@/frontend/components/ui/card"
import { cn } from "@/shared/lib/utils"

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

/** UI for player card. */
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
			<Card
				className={cn(
					"border-2 bg-card shadow-md",
					isActive && "border-primary ring-2 ring-primary/30",
				)}
			>
				<CardContent className="flex items-center gap-3 p-3">
					<div
						className="flex size-12 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white"
						style={{ backgroundColor: color }}
					>
						{initial}
					</div>
					<div>
						<p className="text-sm font-semibold">{displayName}</p>
						<p className="text-xs text-muted-foreground">{vpLabel} VP</p>
					</div>
					<div className="ml-auto flex gap-2 text-xs text-muted-foreground">
						<span title="Resource cards">? {resourceCount}</span>
						<span title="Dev cards">
							<DevCardIcon size={14} className="inline" /> {devCardCount}
						</span>
					</div>
				</CardContent>
			</Card>
		)
	}

	return (
		<Card
			className={cn(
				"bg-card/95 shadow-sm",
				isActive && "border-primary ring-2 ring-primary",
				disconnected && "opacity-60",
			)}
		>
			<CardContent className="flex items-center gap-3 p-3">
				<div className="relative shrink-0">
					<div
						className={cn(
							"flex size-10 items-center justify-center rounded-full font-bold text-white",
							disconnected && "grayscale",
						)}
						style={{ backgroundColor: color }}
					>
						{initial}
					</div>
					<Badge className="absolute -bottom-1 left-1/2 h-5 min-w-5 -translate-x-1/2 bg-primary px-1 text-[10px]">
						{vpLabel}
					</Badge>
				</div>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2">
						<p className="truncate text-sm font-semibold" style={{ color }}>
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
							<span className="flex h-6 w-5 items-center justify-center rounded-sm bg-sky-200 text-[10px] font-bold text-sky-800">
								?
							</span>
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
			</CardContent>
		</Card>
	)
}
