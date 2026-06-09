import { useRef } from "react"
import { DevCardIcon, LargestArmyIcon, LongestRoadIcon } from "@/frontend/components/game/icons"
import { Badge } from "@/frontend/components/ui/badge"
import { Card, CardContent } from "@/frontend/components/ui/card"
import { useAnimationAnchor, useAnchorRegistry } from "@/frontend/game-animation/anchor-registry"
import { LARGEST_ARMY_MIN, LONGEST_ROAD_MIN } from "@/shared/game/types"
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
	variant?: "default" | "overlay"
	/** When set on overlay chips, registers a fly-animation anchor on the card count. */
	anchorUserId?: string
}

function AnchoredResourceCountLabel({
	userId,
	resourceCount,
	mutedText,
}: {
	userId: string
	resourceCount: number
	mutedText: string
}) {
	const ref = useRef<HTMLSpanElement>(null)
	const { playerResourceCountAnchorId } = useAnchorRegistry()
	useAnimationAnchor(playerResourceCountAnchorId(userId), ref)

	return (
		<span ref={ref} title="Resource cards" className={mutedText}>
			{resourceCount} cards
		</span>
	)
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
	variant = "default",
	anchorUserId,
}: PlayerCardProps) {
	const initial = displayName.charAt(0).toUpperCase()
	const vpLabel = formatVictoryPoints(victoryPoints, trueVictoryPoints)
	const isOverlay = variant === "overlay"
	const mutedText = "text-muted-foreground"
	const activeText = "text-foreground"

	const cardBody = (
		<>
			<div className="relative shrink-0">
				<div
					className={cn(
						"flex size-9 items-center justify-center rounded-full text-sm font-bold text-white",
						disconnected && "grayscale",
					)}
					style={{ backgroundColor: color }}
				>
					{initial}
				</div>
				<Badge
					className={cn(
						"absolute -bottom-1 left-1/2 h-5 min-w-5 -translate-x-1/2 px-1 text-[10px]",
						isOverlay ? "bg-primary text-primary-foreground" : "bg-primary",
					)}
				>
					{vpLabel}
				</Badge>
			</div>
			<div className="min-w-0 flex-1">
				<div className="flex items-center gap-2">
					<p className="truncate text-xs font-semibold" style={{ color }}>
						{displayName}
					</p>
					{disconnected && (
						<Badge
							variant="outline"
							className={cn(
								"shrink-0 text-[10px]",
								isOverlay && "border-border text-muted-foreground",
							)}
						>
							Off
						</Badge>
					)}
				</div>
				<div className={cn("mt-0.5 flex items-center gap-2 text-[10px]", mutedText)}>
					{anchorUserId ? (
						<AnchoredResourceCountLabel
							userId={anchorUserId}
							resourceCount={resourceCount}
							mutedText={mutedText}
						/>
					) : (
						<span title="Resource cards">{resourceCount} cards</span>
					)}
					{devCardCount > 0 && (
						<span className="flex items-center gap-0.5" title="Development cards">
							<DevCardIcon size={12} />
							{devCardCount}
						</span>
					)}
					{!isOverlay && <span title="Victory points">{vpLabel} VP</span>}
				</div>
			</div>
			<div className="flex shrink-0 flex-col gap-0.5">
				<div
					className={cn(
						"flex items-center gap-1 text-[10px]",
						hasLongestRoad ? cn("font-semibold", activeText) : mutedText,
					)}
					title={`Longest road (${LONGEST_ROAD_MIN}+ to claim)`}
				>
					<LongestRoadIcon size={12} />
					{longestRoad}
				</div>
				<div
					className={cn(
						"flex items-center gap-1 text-[10px]",
						hasLargestArmy ? cn("font-semibold", activeText) : mutedText,
					)}
					title={`Largest army (${LARGEST_ARMY_MIN}+ knights)`}
				>
					<LargestArmyIcon size={12} />
					{knightsPlayed}
				</div>
			</div>
		</>
	)

	if (isOverlay) {
		return (
			<div
				className={cn(
					"flex items-center gap-2 rounded-lg border border-border/60 bg-game-panel/95 px-2.5 py-2 text-foreground shadow-md backdrop-blur-sm",
					isActive && "border-amber-400/60 ring-2 ring-amber-400/30",
					disconnected && "opacity-50",
				)}
			>
				{cardBody}
			</div>
		)
	}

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
			<CardContent className="flex items-center gap-3 p-3">{cardBody}</CardContent>
		</Card>
	)
}
