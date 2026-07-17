import { HeaderUserMenu } from "@/frontend/components/auth/header-user-menu"
import { RoomLobbyShell } from "@/frontend/components/game-room/room-lobby-shell"
import { cn } from "@/shared/lib/utils"

function Pulse({ className }: { className?: string }) {
	return <div className={cn("animate-pulse rounded-md bg-muted", className)} aria-hidden />
}

/** Lightweight lobby chrome + minimal body while the room route or identity loads. */
export function RoomRoutePending({ roomName }: { roomName: string }) {
	return (
		<RoomLobbyShell roomName={roomName} headerActions={<HeaderUserMenu />}>
			<div role="status" aria-label="Loading room" className="max-w-xl space-y-2">
				<Pulse className="h-3 w-24" />
				<Pulse className="h-8 w-64 max-w-full" />
				<Pulse className="h-4 w-full max-w-md" />
			</div>
		</RoomLobbyShell>
	)
}
