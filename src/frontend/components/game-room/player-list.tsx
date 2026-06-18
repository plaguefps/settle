import type { UserId } from "@/shared/types/ids"
import { Avatar, AvatarFallback } from "@/frontend/components/ui/avatar"
import { Badge } from "@/frontend/components/ui/badge"
import { Button } from "@/frontend/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { cn } from "@/shared/lib/utils"

type PlayerListProps = {
	players: ReadonlyArray<{
		readonly userId: UserId
		readonly displayName: string
		readonly isHost: boolean
		readonly ready: boolean
		readonly color: string
		readonly isBot?: boolean
	}>
	disconnectedUserIds: readonly UserId[]
	userId: UserId
	isHost: boolean
	phase: string
	onKick: (id: UserId) => void
	onRemoveBot: (id: UserId) => void
}

/** UI for player list. */
export function PlayerList({
	players,
	disconnectedUserIds,
	userId,
	isHost,
	phase,
	onKick,
	onRemoveBot,
}: PlayerListProps) {
	return (
		<Card className="shrink-0 bg-card/95">
			<CardHeader className="py-3">
				<CardTitle className="text-sm">Players</CardTitle>
			</CardHeader>
			<CardContent className="space-y-2 pt-0">
				{players.map(p => {
					const disconnected = disconnectedUserIds.includes(p.userId)
					return (
						<div
							key={p.userId}
							className={cn(
								"flex items-center justify-between gap-2",
								disconnected && "opacity-60",
							)}
						>
							<div className="flex min-w-0 items-center gap-2">
								<Avatar size="sm" className={cn(disconnected && "grayscale")}>
									<AvatarFallback
										className="text-[10px] font-semibold text-white"
										style={{ backgroundColor: p.color }}
									>
										{p.displayName.charAt(0).toUpperCase()}
									</AvatarFallback>
								</Avatar>
								<span className="truncate text-sm">{p.displayName}</span>
								{p.isBot && (
									<Badge variant="outline" className="shrink-0 text-[10px]">
										CPU
									</Badge>
								)}
								{disconnected && (
									<Badge variant="outline" className="shrink-0 text-[10px] text-muted-foreground">
										Disconnected
									</Badge>
								)}
								{p.isHost && (
									<Badge variant="secondary" className="shrink-0 text-[10px]">
										host
									</Badge>
								)}
								{phase === "lobby" && p.ready && !p.isBot && (
									<Badge className="shrink-0 text-[10px]">ready</Badge>
								)}
								{phase === "lobby" && p.isBot && (
									<Badge variant="secondary" className="shrink-0 text-[10px]">
										ready
									</Badge>
								)}
							</div>
							{isHost && p.userId !== userId && phase === "lobby" && (
								<Button
									type="button"
									variant="ghost"
									size="sm"
									className="h-7 shrink-0 text-xs text-destructive"
									onClick={() => (p.isBot ? onRemoveBot(p.userId) : onKick(p.userId))}
								>
									{p.isBot ? "remove" : "kick"}
								</Button>
							)}
						</div>
					)
				})}
			</CardContent>
		</Card>
	)
}
