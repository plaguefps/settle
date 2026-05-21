import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"

type PlayerListProps = {
	players: { userId: string; displayName: string; isHost: boolean; ready: boolean; color: string }[]
	userId: string
	isHost: boolean
	phase: string
	onKick: (id: string) => void
}

export function PlayerList({ players, userId, isHost, phase, onKick }: PlayerListProps) {
	return (
		<Card className="bg-card/95 shrink-0">
			<CardHeader className="py-3">
				<CardTitle className="text-sm">Players</CardTitle>
			</CardHeader>
			<CardContent className="space-y-2 pt-0">
				{players.map((p) => (
					<div key={p.userId} className="flex items-center justify-between gap-2">
						<div className="flex items-center gap-2 min-w-0">
							<span
								className="w-3 h-3 rounded-full shrink-0"
								style={{ backgroundColor: p.color }}
							/>
							<span className="text-sm truncate">{p.displayName}</span>
							{p.isHost && (
								<Badge variant="secondary" className="text-[10px] shrink-0">
									host
								</Badge>
							)}
							{phase === "lobby" && p.ready && (
								<Badge className="text-[10px] shrink-0">ready</Badge>
							)}
						</div>
						{isHost && p.userId !== userId && phase === "lobby" && (
							<Button
								type="button"
								variant="ghost"
								size="sm"
								className="text-destructive h-7 text-xs shrink-0"
								onClick={() => onKick(p.userId)}
							>
								kick
							</Button>
						)}
					</div>
				))}
			</CardContent>
		</Card>
	)
}
