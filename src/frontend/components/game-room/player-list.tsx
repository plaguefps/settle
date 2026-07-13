import type { UserId } from "@/shared/types/ids"
import { Avatar, AvatarFallback, AvatarImage } from "@/frontend/components/ui/avatar"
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
		readonly image?: string | null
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
		<Card className="surface-glass shrink-0 shadow-none">
			<CardHeader className="border-b border-border/60 py-4">
				<div className="flex items-center justify-between gap-2">
					<CardTitle className="text-base">Players</CardTitle>
					<span className="text-xs font-medium text-muted-foreground tabular-nums">
						{players.length}/4
					</span>
				</div>
			</CardHeader>
			<CardContent className="space-y-2 pt-4">
				{players.map(p => {
					const disconnected = disconnectedUserIds.includes(p.userId)
					const isYou = p.userId === userId
					return (
						<div
							key={p.userId}
							className={cn(
								"flex items-center justify-between gap-2 rounded-xl border border-transparent px-2.5 py-2 transition-colors",
								isYou && "border-primary/25 bg-primary/5",
								disconnected && "opacity-60",
							)}
						>
							<div className="flex min-w-0 items-center gap-2.5">
								<Avatar size="sm" className={cn(disconnected && "grayscale")}>
									{p.image ? <AvatarImage src={p.image} alt="" /> : null}
									<AvatarFallback
										className="text-[10px] font-semibold text-white"
										style={{ backgroundColor: p.color }}
									>
										{p.displayName.charAt(0).toUpperCase()}
									</AvatarFallback>
								</Avatar>
								<div className="min-w-0">
									<div className="flex min-w-0 flex-wrap items-center gap-1.5">
										<span className="truncate text-sm font-medium">{p.displayName}</span>
										{isYou && (
											<Badge variant="secondary" className="shrink-0 text-[10px]">
												you
											</Badge>
										)}
									</div>
									<div className="mt-0.5 flex flex-wrap gap-1">
										{p.isBot && (
											<Badge variant="outline" className="shrink-0 text-[10px]">
												CPU
											</Badge>
										)}
										{disconnected && (
											<Badge
												variant="outline"
												className="shrink-0 text-[10px] text-muted-foreground"
											>
												Disconnected
											</Badge>
										)}
										{p.isHost && (
											<Badge variant="secondary" className="shrink-0 text-[10px]">
												host
											</Badge>
										)}
										{phase === "lobby" && (p.ready || p.isBot) && (
											<Badge className="shrink-0 bg-success/15 text-[10px] text-success hover:bg-success/15">
												ready
											</Badge>
										)}
									</div>
								</div>
							</div>
							{isHost && p.userId !== userId && phase === "lobby" && (
								<Button
									type="button"
									variant="ghost"
									size="sm"
									className="h-7 shrink-0 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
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
