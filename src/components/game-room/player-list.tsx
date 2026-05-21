import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

type PlayerListProps = {
	players: { userId: string; displayName: string; isHost: boolean; ready: boolean; color: string }[]
	userId: string
	isHost: boolean
	phase: string
	onKick: (id: string) => void
}

export function PlayerList({ players, userId, isHost, phase, onKick }: PlayerListProps) {
	return (
		<Card className="shrink-0 bg-card/95">
			<CardHeader className="py-3">
				<CardTitle className="text-sm">Players</CardTitle>
			</CardHeader>
			<CardContent className="space-y-2 pt-0">
				{players.map(p => (
					<div key={p.userId} className="flex items-center justify-between gap-2">
						<div className="flex min-w-0 items-center gap-2">
							<span
								className="h-3 w-3 shrink-0 rounded-full"
								style={{ backgroundColor: p.color }}
							/>
							<span className="truncate text-sm">{p.displayName}</span>
							{p.isHost && (
								<Badge variant="secondary" className="shrink-0 text-[10px]">
									host
								</Badge>
							)}
							{phase === "lobby" && p.ready && (
								<Badge className="shrink-0 text-[10px]">ready</Badge>
							)}
						</div>
						{isHost && p.userId !== userId && phase === "lobby" && (
							<Button
								type="button"
								variant="ghost"
								size="sm"
								className="h-7 shrink-0 text-xs text-destructive"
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
