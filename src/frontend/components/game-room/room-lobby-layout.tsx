import type { ReactNode } from "react"
import { HeaderUserMenu } from "@/frontend/components/auth/header-user-menu"
import { RoomLobbyShell } from "@/frontend/components/game-room/room-lobby-shell"
import { RoomMenuButton } from "@/frontend/components/game-room/room-menu-button"

type RoomLobbyLayoutProps = {
	roomName: string
	connected: boolean
	children: ReactNode
}

export function RoomLobbyLayout({ roomName, connected, children }: RoomLobbyLayoutProps) {
	return (
		<RoomLobbyShell
			roomName={roomName}
			connected={connected}
			headerActions={
				<>
					<HeaderUserMenu />
					<RoomMenuButton />
				</>
			}
		>
			{children}
		</RoomLobbyShell>
	)
}
