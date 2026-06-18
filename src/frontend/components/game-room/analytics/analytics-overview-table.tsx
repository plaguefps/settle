import type { PlayerOverviewRow } from "@/shared/game/analytics/compute-game-analytics"
import type { GamePublicState } from "@/shared/game/protocol/state/game"
import type { ReactNode } from "react"
import { AnalyticsPlayerName } from "@/frontend/components/game-room/analytics/analytics-player-name"
import { CityIcon, DevCardIcon, RoadIcon, SettlementIcon } from "@/frontend/components/game/icons"
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/frontend/components/ui/table"

const PIECE_ICON_SIZE = 20
const NEUTRAL_PIECE_COLOR = "#64748b"

type AnalyticsOverviewTableProps = {
	publicState: GamePublicState
	rows: PlayerOverviewRow[]
}

function IconHead({ label, children }: { label: string; children: ReactNode }) {
	return (
		<span className="inline-flex justify-end" title={label} aria-label={label}>
			{children}
		</span>
	)
}

/** Tab 1: per-player building and dev card stats. */
export function AnalyticsOverviewTable({ publicState, rows }: AnalyticsOverviewTableProps) {
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead>Name</TableHead>
					<TableHead className="text-right">
						<IconHead label="Roads">
							<RoadIcon size={PIECE_ICON_SIZE} color={NEUTRAL_PIECE_COLOR} />
						</IconHead>
					</TableHead>
					<TableHead className="text-right">
						<IconHead label="Settlements">
							<SettlementIcon size={PIECE_ICON_SIZE} color={NEUTRAL_PIECE_COLOR} />
						</IconHead>
					</TableHead>
					<TableHead className="text-right">
						<IconHead label="Cities">
							<CityIcon size={PIECE_ICON_SIZE} color={NEUTRAL_PIECE_COLOR} />
						</IconHead>
					</TableHead>
					<TableHead className="text-right">
						<IconHead label="Victory point cards">
							<DevCardIcon type="victory_point" size={PIECE_ICON_SIZE} />
						</IconHead>
					</TableHead>
					<TableHead className="text-right">
						<IconHead label="Knights played">
							<DevCardIcon type="knight" size={PIECE_ICON_SIZE} />
						</IconHead>
					</TableHead>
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
