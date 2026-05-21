import { SettlementIcon, RoadIcon } from "@/components/game/icons"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ScrollArea } from "@/components/ui/scroll-area"

export type GameLogEntry = {
	id: string
	playerName: string
	playerColor: string
	message: string
	piece?: "settlement" | "road" | "city"
}

const MOCK_ENTRIES: GameLogEntry[] = [
	{
		id: "welcome",
		playerName: "System",
		playerColor: "#64748b",
		message: "Welcome to the game! Good luck settling the island.",
	},
	{
		id: "1",
		playerName: "Spense",
		playerColor: "#f97316",
		message: "placed a Settlement",
		piece: "settlement",
	},
	{
		id: "2",
		playerName: "Herzel",
		playerColor: "#22c55e",
		message: "placed a Road",
		piece: "road",
	},
	{
		id: "3",
		playerName: "Bravin",
		playerColor: "#ef4444",
		message: "placed a Settlement",
		piece: "settlement",
	},
]

function LogPieceIcon({ piece, color }: { piece?: GameLogEntry["piece"]; color: string }) {
	if (piece === "settlement") return <SettlementIcon size={18} color={color} />
	if (piece === "road") return <RoadIcon size={18} color={color} />
	if (piece === "city") return <SettlementIcon size={18} color={color} />
	return null
}

type GameLogProps = {
	entries?: GameLogEntry[]
}

export function GameLog({ entries = MOCK_ENTRIES }: GameLogProps) {
	return (
		<Card className="flex flex-col min-h-0 flex-1 bg-card shadow-sm border-0">
			<CardHeader className="py-3 px-4 shrink-0">
				<CardTitle className="text-sm font-semibold text-muted-foreground">Game Log</CardTitle>
			</CardHeader>
			<CardContent className="p-0 flex-1 min-h-0">
				<ScrollArea className="h-[200px] px-4 pb-4">
					<ul className="space-y-2 text-sm">
						{entries.map((entry) => (
							<li key={entry.id} className="flex items-start gap-2">
								{entry.piece && (
									<span className="shrink-0 mt-0.5">
										<LogPieceIcon piece={entry.piece} color={entry.playerColor} />
									</span>
								)}
								<span>
									{entry.playerName !== "System" && (
										<span className="font-semibold" style={{ color: entry.playerColor }}>
											{entry.playerName}{" "}
										</span>
									)}
									<span className="text-foreground/90">{entry.message}</span>
								</span>
							</li>
						))}
					</ul>
				</ScrollArea>
			</CardContent>
		</Card>
	)
}
