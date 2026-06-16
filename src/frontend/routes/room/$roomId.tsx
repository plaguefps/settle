import { createFileRoute } from "@tanstack/react-router"
import { useEffect } from "react"
import { toast } from "sonner"
import { RoomGameView } from "@/frontend/components/game-room/room-game-view"
import { RoomLobbyLayout } from "@/frontend/components/game-room/room-lobby-layout"
import { RoomLobbyView } from "@/frontend/components/game-room/room-lobby-view"
import { usePlayerIdentity } from "@/frontend/hooks/use-player-identity"
import { useRoomBootstrap } from "@/frontend/hooks/use-room-bootstrap"
import { useRoomSocket } from "@/frontend/hooks/use-room-socket"
import { formatAppError } from "@/shared/errors/game"

/** Route. */
export const Route = createFileRoute("/room/$roomId")({
	component: RoomPage,
})

function RoomPage() {
	const { roomId } = Route.useParams()
	const { identity, isReady } = usePlayerIdentity()
	const bootstrapReady = isReady && !!identity?.userId
	const bootstrapQuery = useRoomBootstrap(roomId, bootstrapReady)
	const canConnect = bootstrapQuery.isSuccess
	const { publicState, privateState, connected, lastError, sendAction } = useRoomSocket(
		roomId,
		canConnect,
		bootstrapQuery.data,
	)

	const errorMessage = formatAppError(lastError)

	useEffect(() => {
		if (errorMessage) toast.error(errorMessage)
	}, [errorMessage])

	if (!isReady || !identity) {
		return (
			<div className="flex min-h-screen items-center justify-center bg-game-ocean text-primary-foreground">
				<p className="text-muted-foreground">Loading…</p>
			</div>
		)
	}

	const userId = identity.userId
	const phase = publicState?.phase ?? "lobby"
	const inLobby = phase === "lobby"
	const roomName = publicState?.name ?? roomId

	if (inLobby) {
		return (
			<RoomLobbyLayout roomName={roomName} connected={connected}>
				<RoomLobbyView
					publicState={publicState}
					connected={connected}
					userId={userId}
					sendAction={sendAction}
				/>
			</RoomLobbyLayout>
		)
	}

	return (
		<RoomGameView
			userId={userId}
			publicState={publicState}
			privateState={privateState}
			sendAction={sendAction}
		/>
	)
}
