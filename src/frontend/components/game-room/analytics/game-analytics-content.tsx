import type { GameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import { AnalyticsBarChart } from "@/frontend/components/game-room/analytics/analytics-bar-chart"
import { AnalyticsOverviewTable } from "@/frontend/components/game-room/analytics/analytics-overview-table"
import { AnalyticsSourceTable } from "@/frontend/components/game-room/analytics/analytics-source-table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs"

type AnalyticsTabId = "overview" | "dice" | "resources" | "sources"

type GameAnalyticsContentProps = {
	analytics: GameAnalytics
	defaultTab?: AnalyticsTabId
}

/** Shared four-tab analytics body for mid-game and end-game modals. */
export function GameAnalyticsContent({
	analytics,
	defaultTab = "overview",
}: GameAnalyticsContentProps) {
	return (
		<Tabs defaultValue={defaultTab} className="flex min-h-0 flex-1 flex-col gap-3">
			<TabsList className="w-full flex-wrap">
				<TabsTrigger value="overview">Overview</TabsTrigger>
				<TabsTrigger value="dice">Dice rolls</TabsTrigger>
				<TabsTrigger value="resources">Resources</TabsTrigger>
				<TabsTrigger value="sources">Sources</TabsTrigger>
			</TabsList>

			<TabsContent value="overview" className="min-h-0 flex-1 overflow-auto">
				<AnalyticsOverviewTable rows={analytics.overview} />
			</TabsContent>
			<TabsContent value="dice" className="min-h-0 flex-1 overflow-auto">
				<AnalyticsBarChart
					data={analytics.diceRolls.map(bucket => ({
						label: String(bucket.total),
						count: bucket.count,
					}))}
					valueLabel="Rolls"
					color="var(--chart-1)"
				/>
			</TabsContent>
			<TabsContent value="resources" className="min-h-0 flex-1 overflow-auto">
				<AnalyticsBarChart
					data={analytics.resourcesProduced.map(bucket => ({
						label: bucket.label,
						count: bucket.count,
					}))}
					valueLabel="Cards"
					color="var(--chart-2)"
				/>
			</TabsContent>
			<TabsContent value="sources" className="min-h-0 flex-1 overflow-auto">
				<AnalyticsSourceTable rows={analytics.resourceSources} />
			</TabsContent>
		</Tabs>
	)
}
