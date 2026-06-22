import { createFileRoute } from "@tanstack/react-router"
import { useEffect } from "react"
import { toast } from "sonner"
import { RoomActionFeedbackProvider } from "@/frontend/components/game-room/room-action-feedback-context"
import { RoomGameView } from "@/frontend/components/game-room/room-game-view"
import { RoomLobbyLayout } from "@/frontend/components/game-room/room-lobby-layout"
import { RoomLobbyView } from "@/frontend/components/game-room/room-lobby-view"
import { RoomMenuProvider, useRoomMenu } from "@/frontend/components/game-room/room-menu-context"
import { usePlayerIdentity } from "@/frontend/hooks/use-player-identity"
import { useRoomBootstrap } from "@/frontend/hooks/use-room-bootstrap"
import { useRoomSocket } from "@/frontend/hooks/use-room-socket"
import { useRoomVolumeHotkeys } from "@/frontend/hooks/use-room-volume-hotkeys"

/** Route. */
export const Route = createFileRoute("/room/$roomId")({
	component: RoomPage,
})

function RoomPageContent() {
	const { roomId } = Route.useParams()
	const { identity, isReady } = usePlayerIdentity()
	const { open: menuOpen } = useRoomMenu()
	useRoomVolumeHotkeys({ enabled: !menuOpen })
	const bootstrapReady = isReady && !!identity?.userId
	const bootstrapQuery = useRoomBootstrap(roomId, bootstrapReady)
	const canConnect = bootstrapQuery.isSuccess
	const { publicState, privateState, connected, actionHint, lastError, sendAction } = useRoomSocket(
		roomId,
		canConnect,
		bootstrapQuery.data,
	)

	useEffect(() => {
		if (lastError) toast.error(lastError)
	}, [lastError])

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

	return (
		<RoomActionFeedbackProvider actionHint={actionHint}>
			{inLobby ? (
				<RoomLobbyLayout roomName={roomName} connected={connected}>
					<RoomLobbyView
						publicState={publicState}
						connected={connected}
						userId={userId}
						sendAction={sendAction}
					/>
				</RoomLobbyLayout>
			) : (
				<RoomGameView
					userId={userId}
					publicState={publicState}
					privateState={privateState}
					sendAction={sendAction}
				/>
			)}
		</RoomActionFeedbackProvider>
	)
}

function RoomPage() {
	return (
		<RoomMenuProvider>
			<RoomPageContent />
		</RoomMenuProvider>
	)
}
