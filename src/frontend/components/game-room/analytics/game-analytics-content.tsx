import type { GameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { AnalyticsBarChart } from "@/frontend/components/game-room/analytics/analytics-bar-chart"
import { AnalyticsOverviewTable } from "@/frontend/components/game-room/analytics/analytics-overview-table"
import { AnalyticsSourceTable } from "@/frontend/components/game-room/analytics/analytics-source-table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs"

type AnalyticsTabId = "overview" | "dice" | "resources" | "sources"

type GameAnalyticsContentProps = {
	publicState: GamePublicState
	viewerUserId: string
	analytics: GameAnalytics
	defaultTab?: AnalyticsTabId
}

/** Shared four-tab analytics body for mid-game and end-game modals. */
export function GameAnalyticsContent({
	publicState,
	viewerUserId,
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
				<AnalyticsOverviewTable
					publicState={publicState}
					viewerUserId={viewerUserId}
					rows={analytics.overview}
				/>
			</TabsContent>
			<TabsContent value="dice" className="min-h-0 flex-1 overflow-auto">
				<AnalyticsBarChart
					variant="dice"
					data={analytics.diceRolls.map(bucket => ({
						label: String(bucket.total),
						count: bucket.count,
					}))}
					valueLabel="Rolls"
				/>
			</TabsContent>
			<TabsContent value="resources" className="min-h-0 flex-1 overflow-auto">
				<AnalyticsBarChart
					variant="resource"
					data={analytics.resourcesProduced.map(bucket => ({
						resource: bucket.resource,
						count: bucket.count,
					}))}
					valueLabel="Cards"
				/>
			</TabsContent>
			<TabsContent value="sources" className="min-h-0 flex-1 overflow-auto">
				<AnalyticsSourceTable publicState={publicState} rows={analytics.resourceSources} />
			</TabsContent>
		</Tabs>
	)
}
