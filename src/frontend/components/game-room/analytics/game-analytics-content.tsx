import type { GameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import { useState } from "react"
import { AnalyticsBarChart } from "@/frontend/components/game-room/analytics/analytics-bar-chart"
import { AnalyticsOverviewTable } from "@/frontend/components/game-room/analytics/analytics-overview-table"
import { AnalyticsSourceTable } from "@/frontend/components/game-room/analytics/analytics-source-table"
import { Button } from "@/frontend/components/ui/button"
import { cn } from "@/shared/lib/utils"

const TABS = [
	{ id: "overview", label: "Overview" },
	{ id: "dice", label: "Dice rolls" },
	{ id: "resources", label: "Resources" },
	{ id: "sources", label: "Sources" },
] as const

type AnalyticsTabId = (typeof TABS)[number]["id"]

type GameAnalyticsContentProps = {
	analytics: GameAnalytics
	defaultTab?: AnalyticsTabId
}

/** Shared four-tab analytics body for mid-game and end-game modals. */
export function GameAnalyticsContent({
	analytics,
	defaultTab = "overview",
}: GameAnalyticsContentProps) {
	const [activeTab, setActiveTab] = useState<AnalyticsTabId>(defaultTab)

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-3">
			<div className="flex flex-wrap gap-1 rounded-lg bg-muted/50 p-1">
				{TABS.map(tab => (
					<Button
						key={tab.id}
						type="button"
						size="sm"
						variant={activeTab === tab.id ? "default" : "ghost"}
						className={cn("h-8", activeTab !== tab.id && "text-muted-foreground")}
						onClick={() => setActiveTab(tab.id)}
					>
						{tab.label}
					</Button>
				))}
			</div>

			<div className="min-h-0 flex-1 overflow-auto">
				{activeTab === "overview" ? <AnalyticsOverviewTable rows={analytics.overview} /> : null}
				{activeTab === "dice" ? (
					<AnalyticsBarChart
						data={analytics.diceRolls.map(bucket => ({
							label: String(bucket.total),
							count: bucket.count,
						}))}
						valueLabel="Rolls"
						color="var(--chart-1)"
					/>
				) : null}
				{activeTab === "resources" ? (
					<AnalyticsBarChart
						data={analytics.resourcesProduced.map(bucket => ({
							label: bucket.label,
							count: bucket.count,
						}))}
						valueLabel="Cards"
						color="var(--chart-2)"
					/>
				) : null}
				{activeTab === "sources" ? <AnalyticsSourceTable rows={analytics.resourceSources} /> : null}
			</div>
		</div>
	)
}
