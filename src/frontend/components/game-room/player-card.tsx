import type { UserId } from "@/shared/types/ids"
import { useRef, type ReactNode } from "react"
import { DevCardIcon, LargestArmyIcon, LongestRoadIcon } from "@/frontend/components/game/icons"
import { Avatar, AvatarFallback, AvatarImage } from "@/frontend/components/ui/avatar"
import { Badge } from "@/frontend/components/ui/badge"
import { Card, CardContent } from "@/frontend/components/ui/card"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/frontend/components/ui/tooltip"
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
	image?: string | null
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
	anchorUserId?: UserId
}

function StatTooltip({ label, children }: { label: string; children: ReactNode }) {
	return (
		<Tooltip>
			<TooltipTrigger render={<span className="inline-flex items-center gap-0.5" />}>
				{children}
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	)
}

function PlayerAvatar({
	initial,
	color,
	image,
	disconnected,
	size = "default",
}: {
	initial: string
	color: string
	image?: string | null
	disconnected?: boolean
	size?: "default" | "lg"
}) {
	return (
		<Avatar
			size={size === "lg" ? "lg" : "default"}
			className={cn("size-9", size === "lg" && "size-12", disconnected && "grayscale")}
		>
			{image ? <AvatarImage src={image} alt="" /> : null}
			<AvatarFallback className="text-sm font-bold text-white" style={{ backgroundColor: color }}>
				{initial}
			</AvatarFallback>
		</Avatar>
	)
}

function AnchoredResourceCountLabel({
	userId,
	resourceCount,
	mutedText,
}: {
	userId: UserId
	resourceCount: number
	mutedText: string
}) {
	const ref = useRef<HTMLSpanElement>(null)
	const { playerResourceCountAnchorId } = useAnchorRegistry()
	useAnimationAnchor(playerResourceCountAnchorId(userId), ref)

	return (
		<StatTooltip label="Resource cards">
			<span ref={ref} className={mutedText}>
				{resourceCount} cards
			</span>
		</StatTooltip>
	)
}

/** UI for player card. */
export function PlayerCard({
	displayName,
	color,
	image,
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
				<PlayerAvatar initial={initial} color={color} image={image} disconnected={disconnected} />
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
						<StatTooltip label="Resource cards">
							<span>{resourceCount} cards</span>
						</StatTooltip>
					)}
					<StatTooltip label="Development cards">
						<span className="flex items-center gap-0.5">
							<DevCardIcon size={12} />
							{devCardCount}
						</span>
					</StatTooltip>
					{!isOverlay && (
						<StatTooltip label="Victory points">
							<span>{vpLabel} VP</span>
						</StatTooltip>
					)}
				</div>
			</div>
			<div className="flex shrink-0 flex-col gap-0.5">
				<StatTooltip label={`Longest road (${LONGEST_ROAD_MIN}+ to claim)`}>
					<div
						className={cn(
							"flex items-center gap-1 text-[10px]",
							hasLongestRoad ? cn("font-semibold", activeText) : mutedText,
						)}
					>
						<LongestRoadIcon size={12} />
						{longestRoad}
					</div>
				</StatTooltip>
				<StatTooltip label={`Largest army (${LARGEST_ARMY_MIN}+ knights)`}>
					<div
						className={cn(
							"flex items-center gap-1 text-[10px]",
							hasLargestArmy ? cn("font-semibold", activeText) : mutedText,
						)}
					>
						<LargestArmyIcon size={12} />
						{knightsPlayed}
					</div>
				</StatTooltip>
			</div>
		</>
	)

	if (isOverlay) {
		return (
			<div
				className={cn(
					"flex items-center gap-2 rounded-lg border border-game-chrome-border bg-game-panel px-2.5 py-2 text-game-panel-foreground shadow-md backdrop-blur-sm",
					isActive && "border-warning/70 ring-2 ring-warning/35",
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
					<PlayerAvatar initial={initial} color={color} image={image} size="lg" />
					<div>
						<p className="text-sm font-semibold">{displayName}</p>
						<p className="text-xs text-muted-foreground">{vpLabel} VP</p>
					</div>
					<div className="ml-auto flex gap-2 text-xs text-muted-foreground">
						<StatTooltip label="Resource cards">
							<span>? {resourceCount}</span>
						</StatTooltip>
						<StatTooltip label="Dev cards">
							<span className="inline-flex items-center gap-0.5">
								<DevCardIcon size={14} /> {devCardCount}
							</span>
						</StatTooltip>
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
