import { forwardRef } from "react"
import { DevCardIcon, LargestArmyIcon, LongestRoadIcon } from "@/frontend/components/game/icons"
import { cn } from "@/shared/lib/utils"

type TablePlayerPanelProps = {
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

function formatVictoryPoints(publicVp: number, trueVp?: number): string {
	if (trueVp !== undefined && trueVp > publicVp) return `${publicVp} (${trueVp})`
	return String(publicVp)
}

/** Tactile player panel for the tabletop layout around the board. */
export const TablePlayerPanel = forwardRef<HTMLDivElement, TablePlayerPanelProps>(
	function TablePlayerPanel(
		{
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
		},
		ref,
	) {
		const initial = displayName.charAt(0).toUpperCase()
		const vpLabel = formatVictoryPoints(victoryPoints, trueVictoryPoints)

		return (
			<div
				ref={ref}
				className={cn(
					"relative rounded-xl border-2 bg-[oklch(0.94_0.02_75)] shadow-[0_4px_12px_oklch(0.2_0.04_50/0.25)]",
					"before:pointer-events-none before:absolute before:inset-0 before:rounded-[10px] before:ring-1 before:ring-white/40 before:ring-inset",
					isActive && "border-[oklch(0.72_0.14_75)] ring-2 ring-[oklch(0.72_0.14_75/0.35)]",
					disconnected && "opacity-60 grayscale",
					compact ? "p-2" : "p-3",
				)}
			>
				<div className="flex items-center gap-2.5">
					<div
						className={cn(
							"flex shrink-0 items-center justify-center rounded-full font-bold text-white shadow-inner",
							compact ? "size-9 text-sm" : "size-10 text-base",
						)}
						style={{ backgroundColor: color }}
					>
						{initial}
					</div>
					<div className="min-w-0 flex-1">
						<p
							className={cn(
								"truncate font-semibold text-[oklch(0.28_0.04_50)]",
								compact ? "text-xs" : "text-sm",
							)}
							style={{ color }}
						>
							{displayName}
						</p>
						<p className="text-[10px] font-medium text-[oklch(0.45_0.03_55)]">{vpLabel} VP</p>
					</div>
					<div className="flex shrink-0 flex-col items-end gap-0.5 text-[10px] text-[oklch(0.42_0.03_55)]">
						<span className="flex items-center gap-1" title="Resource cards">
							<span className="inline-flex h-5 w-4 items-center justify-center rounded-sm bg-[oklch(0.88_0.04_85)] text-[9px] font-bold shadow-sm">
								?
							</span>
							{resourceCount}
						</span>
						<span className="flex items-center gap-1" title="Development cards">
							<DevCardIcon size={12} />
							{devCardCount}
						</span>
					</div>
				</div>
				{!compact && (
					<div className="mt-2 flex items-center justify-between border-t border-[oklch(0.82_0.03_70)] pt-2 text-[10px]">
						<span
							className={cn(
								"flex items-center gap-1",
								hasLongestRoad
									? "font-semibold text-[oklch(0.35_0.05_50)]"
									: "text-[oklch(0.55_0.02_55)]",
							)}
						>
							<LongestRoadIcon size={12} />
							{longestRoad}
						</span>
						<span
							className={cn(
								"flex items-center gap-1",
								hasLargestArmy
									? "font-semibold text-[oklch(0.35_0.05_50)]"
									: "text-[oklch(0.55_0.02_55)]",
							)}
						>
							<LargestArmyIcon size={12} />
							{knightsPlayed}
						</span>
					</div>
				)}
			</div>
		)
	},
)
