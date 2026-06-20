import type { GameAnalytics } from "@/shared/game/analytics/compute-game-analytics"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { UserId } from "@/shared/types/ids"
import { AnalyticsBarChart } from "@/frontend/components/game-room/analytics/analytics-bar-chart"
import { AnalyticsOverviewTable } from "@/frontend/components/game-room/analytics/analytics-overview-table"
import { AnalyticsSourceTable } from "@/frontend/components/game-room/analytics/analytics-source-table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs"
import { cn } from "@/shared/lib/utils"

type AnalyticsTabId = "overview" | "dice" | "resources" | "sources"

const TAB_PANEL_BASE = cn(
	"absolute inset-0 outline-none",
	"transition-opacity duration-200 ease-out",
	"data-[hidden]:pointer-events-none data-[hidden]:opacity-0",
)

const TABLE_TAB_PANEL_CLASS = cn(TAB_PANEL_BASE, "overflow-auto")
const CHART_TAB_PANEL_CLASS = cn(TAB_PANEL_BASE, "overflow-hidden")

/** Fixed-height panel region sized to the tallest tab (charts) so tab switches do not resize the modal. */
const TAB_PANEL_HEIGHT = "h-[360px]"

type GameAnalyticsContentProps = {
	publicState: GamePublicState
	viewerUserId: UserId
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
		<Tabs defaultValue={defaultTab} className="flex flex-col gap-3">
			<TabsList className="w-full shrink-0 flex-wrap">
				<TabsTrigger value="overview">Overview</TabsTrigger>
				<TabsTrigger value="dice">Dice rolls</TabsTrigger>
				<TabsTrigger value="resources">Resources</TabsTrigger>
				<TabsTrigger value="sources">Sources</TabsTrigger>
			</TabsList>

			<div className={cn("relative w-full shrink-0", TAB_PANEL_HEIGHT)}>
				<TabsContent value="overview" className={TABLE_TAB_PANEL_CLASS}>
					<AnalyticsOverviewTable
						publicState={publicState}
						viewerUserId={viewerUserId}
						rows={analytics.overview}
					/>
				</TabsContent>
				<TabsContent value="dice" className={CHART_TAB_PANEL_CLASS}>
					<AnalyticsBarChart
						variant="dice"
						data={analytics.diceRolls.map(bucket => ({
							label: String(bucket.total),
							count: bucket.count,
						}))}
						valueLabel="Rolls"
					/>
				</TabsContent>
				<TabsContent value="resources" className={CHART_TAB_PANEL_CLASS}>
					<AnalyticsBarChart
						variant="resource"
						data={analytics.resourcesProduced.map(bucket => ({
							resource: bucket.resource,
							count: bucket.count,
						}))}
						valueLabel="Cards"
					/>
				</TabsContent>
				<TabsContent value="sources" className={TABLE_TAB_PANEL_CLASS}>
					<AnalyticsSourceTable publicState={publicState} rows={analytics.resourceSources} />
				</TabsContent>
			</div>
		</Tabs>
	)
}
