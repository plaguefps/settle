import { DevCardIcon, LargestArmyIcon, LongestRoadIcon } from "@/components/game/icons"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

type PlayerCardProps = {
	displayName: string
	color: string
	victoryPoints: number
	resourceCount: number
	devCardCount: number
	longestRoad: number
	knightsPlayed: number
	hasLongestRoad: boolean
	hasLargestArmy: boolean
	isActive?: boolean
	compact?: boolean
}

export function PlayerCard({
	displayName,
	color,
	victoryPoints,
	resourceCount,
	devCardCount,
	longestRoad,
	knightsPlayed,
	hasLongestRoad,
	hasLargestArmy,
	isActive = false,
	compact = false,
}: PlayerCardProps) {
	const initial = displayName.charAt(0).toUpperCase()

	if (compact) {
		return (
			<Card
				className={cn(
					"bg-card border-2 shadow-md",
					isActive && "border-primary ring-2 ring-primary/30",
				)}
			>
				<CardContent className="flex items-center gap-3 p-3">
					<div
						className="size-12 rounded-full flex items-center justify-center text-white font-bold text-lg shrink-0"
						style={{ backgroundColor: color }}
					>
						{initial}
					</div>
					<div>
						<p className="font-semibold text-sm">{displayName}</p>
						<p className="text-xs text-muted-foreground">{victoryPoints} VP</p>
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
				isActive && "ring-2 ring-primary border-primary",
			)}
		>
			<CardContent className="flex items-center gap-3 p-3">
				<div className="relative shrink-0">
					<div
						className="size-10 rounded-full flex items-center justify-center text-white font-bold"
						style={{ backgroundColor: color }}
					>
						{initial}
					</div>
					<Badge className="absolute -bottom-1 left-1/2 -translate-x-1/2 h-5 min-w-5 px-1 text-[10px] bg-primary">
						{victoryPoints}
					</Badge>
				</div>
				<div className="flex-1 min-w-0">
					<p className="font-semibold text-sm truncate" style={{ color }}>
						{displayName}
					</p>
					<div className="flex items-center gap-2 mt-1">
						<div className="flex items-center gap-1 text-xs text-muted-foreground" title="Resource cards">
							<span className="w-5 h-6 rounded-sm bg-sky-200 flex items-center justify-center text-[10px] font-bold text-sky-800">
								?
							</span>
							{resourceCount}
						</div>
						<div className="flex items-center gap-1 text-xs text-muted-foreground" title="Development cards">
							<DevCardIcon size={16} />
							{devCardCount}
						</div>
					</div>
				</div>
				<div className="flex flex-col gap-1 shrink-0">
					<div
						className={cn(
							"flex items-center gap-1 text-xs",
							hasLongestRoad ? "text-foreground font-medium" : "text-muted-foreground/60",
						)}
						title="Longest road"
					>
						<LongestRoadIcon size={14} />
						{longestRoad}
					</div>
					<div
						className={cn(
							"flex items-center gap-1 text-xs",
							hasLargestArmy ? "text-foreground font-medium" : "text-muted-foreground/60",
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
