import type { PlayerResourceSourceRow } from "@/shared/game/analytics/compute-game-analytics"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import { AnalyticsPlayerName } from "@/frontend/components/game-room/analytics/analytics-player-name"
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/frontend/components/ui/table"
import { cn } from "@/shared/lib/utils"

type AnalyticsSourceTableProps = {
	publicState: GamePublicState
	rows: PlayerResourceSourceRow[]
}

function highlightClass(isTop: boolean): string {
	return cn(isTop && "font-semibold text-amber-700 dark:text-amber-300")
}

/** Tab 4: where each player got the most resources. */
export function AnalyticsSourceTable({ publicState, rows }: AnalyticsSourceTableProps) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Player</TableHead>
					<TableHead className="text-right">Produced</TableHead>
					<TableHead className="text-right">Trading</TableHead>
					<TableHead className="text-right">Stolen</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map(row => (
					<TableRow key={row.userId}>
						<TableCell>
							<AnalyticsPlayerName
								publicState={publicState}
								userId={row.userId}
								displayName={row.displayName}
							/>
						</TableCell>
						<TableCell
							className={cn(
								"text-right tabular-nums",
								highlightClass(row.topSource === "produced"),
							)}
						>
							{row.produced}
						</TableCell>
						<TableCell
							className={cn("text-right tabular-nums", highlightClass(row.topSource === "trading"))}
						>
							{row.trading}
						</TableCell>
						<TableCell
							className={cn("text-right tabular-nums", highlightClass(row.topSource === "stolen"))}
						>
							{row.stolen}
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	)
}
