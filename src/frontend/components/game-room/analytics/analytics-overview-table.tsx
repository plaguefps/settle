import type { PlayerOverviewRow } from "@/shared/game/analytics/compute-game-analytics"
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/frontend/components/ui/table"

type AnalyticsOverviewTableProps = {
	rows: PlayerOverviewRow[]
}

/** Tab 1: per-player building and dev card stats. */
export function AnalyticsOverviewTable({ rows }: AnalyticsOverviewTableProps) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Name</TableHead>
					<TableHead className="text-right">Roads</TableHead>
					<TableHead className="text-right">Settlements</TableHead>
					<TableHead className="text-right">Cities</TableHead>
					<TableHead className="text-right">VP cards</TableHead>
					<TableHead className="text-right">Knights</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map(row => (
					<TableRow key={row.userId}>
						<TableCell className="font-medium">{row.displayName}</TableCell>
						<TableCell className="text-right tabular-nums">{row.roadsBuilt}</TableCell>
						<TableCell className="text-right tabular-nums">{row.settlementsBuilt}</TableCell>
						<TableCell className="text-right tabular-nums">{row.citiesBuilt}</TableCell>
						<TableCell className="text-right tabular-nums">
							{row.victoryPointCards == null ? "—" : row.victoryPointCards}
						</TableCell>
						<TableCell className="text-right tabular-nums">{row.knightsPlayed}</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	)
}
