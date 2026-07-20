import { HeaderUserMenu } from "@/frontend/components/auth/header-user-menu"
import { LobbyCardHeader } from "@/frontend/components/game-room/lobby-card-header"
import { RoomLobbyShell } from "@/frontend/components/game-room/room-lobby-shell"
import { Card, CardContent, CardTitle } from "@/frontend/components/ui/card"
import { cn } from "@/shared/lib/utils"

function Pulse({ className }: { className?: string }) {
	return <div className={cn("animate-pulse rounded-md bg-muted", className)} aria-hidden />
}

function PlayerRowSkeleton() {
	return (
		<div className="flex items-center gap-2.5 rounded-xl px-2.5 py-2">
			<Pulse className="size-8 shrink-0 rounded-full" />
			<div className="min-w-0 flex-1 space-y-1.5">
				<Pulse className="h-3.5 w-28 max-w-full" />
				<Pulse className="h-3 w-12" />
			</div>
		</div>
	)
}

function PlayersCardSkeleton() {
	return (
		<Card className="surface-glass shrink-0 shadow-none">
			<LobbyCardHeader>
				<div className="flex items-center justify-between gap-2">
					<CardTitle className="text-lg">Players</CardTitle>
					<Pulse className="h-3 w-8" />
				</div>
			</LobbyCardHeader>
			<CardContent className="space-y-2 pt-4">
				<PlayerRowSkeleton />
				<PlayerRowSkeleton />
				<PlayerRowSkeleton />
			</CardContent>
		</Card>
	)
}

function SettingsCardSkeleton() {
	return (
		<Card className="surface-glass shadow-none">
			<LobbyCardHeader centered>
				<CardTitle className="text-lg">Game settings</CardTitle>
			</LobbyCardHeader>
			<CardContent className="space-y-6 pt-5">
				<div className="space-y-3">
					<div className="flex items-center justify-between gap-2">
						<Pulse className="h-4 w-36" />
						<Pulse className="h-6 w-8" />
					</div>
					<Pulse className="h-2 w-full rounded-full" />
				</div>
				<div className="space-y-3">
					<div className="flex items-center justify-between gap-2">
						<Pulse className="h-4 w-24" />
						<Pulse className="h-6 w-10" />
					</div>
					<Pulse className="h-2 w-full rounded-full" />
					<Pulse className="h-3 w-40" />
				</div>
			</CardContent>
		</Card>
	)
}

function MatchControlsCardSkeleton() {
	return (
		<Card className="surface-glass shadow-none">
			<LobbyCardHeader centered>
				<CardTitle className="text-lg">Match controls</CardTitle>
			</LobbyCardHeader>
			<CardContent className="space-y-4 pt-5">
				<Pulse className="h-10 w-full rounded-lg" />
				<Pulse className="h-14 w-full rounded-xl" />
				<div className="flex flex-col gap-2 sm:flex-row">
					<Pulse className="h-9 flex-1 rounded-lg" />
					<Pulse className="h-9 flex-1 rounded-lg" />
				</div>
				<Pulse className="h-3 w-64 max-w-full" />
			</CardContent>
		</Card>
	)
}

/** Lobby chrome + body skeleton matching {@link RoomLobbyView} while the room route loads. */
export function RoomRoutePending({ roomName }: { roomName: string }) {
	return (
		<RoomLobbyShell
			roomName={roomName}
			headerActions={
				<>
					<HeaderUserMenu />
					<Pulse className="size-8 shrink-0 rounded-md" />
				</>
			}
		>
			<div role="status" aria-label="Loading room" className="space-y-6">
				<div className="max-w-xl space-y-2">
					<Pulse className="h-3.5 w-24" />
					<Pulse className="h-8 w-64 max-w-full sm:h-9" />
					<Pulse className="h-4 w-full max-w-md" />
				</div>

				<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
					<PlayersCardSkeleton />
					<div className="space-y-6">
						<SettingsCardSkeleton />
						<MatchControlsCardSkeleton />
					</div>
				</div>
			</div>
		</RoomLobbyShell>
	)
}
