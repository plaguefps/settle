import { createFileRoute, Link } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useEffect, useState } from "react"
import { RoomGameView } from "@/components/game-room/room-game-view"
import { RoomLobbyLayout } from "@/components/game-room/room-lobby-layout"
import { RoomLobbyView } from "@/components/game-room/room-lobby-view"
import { formatAppError } from "@/errors/game"
import { useRoomSocket } from "@/hooks/use-room-socket"
import { authClient } from "@/lib/auth-client"
import { joinRoomFn } from "@/lib/room.functions"

/** Route. */
export const Route = createFileRoute("/room/$roomId")({
	component: RoomPage,
})

function RoomPage() {
	const { roomId } = Route.useParams()
	const { data: session } = authClient.useSession()
	const userId = session?.user.id ?? ""
	const displayName = session?.user.name ?? "Player"
	const joinRoom = useServerFn(joinRoomFn)
	const [joinError, setJoinError] = useState<string | null>(null)
	const [canConnect, setCanConnect] = useState(false)
	const { publicState, privateState, connected, lastError, sendAction } = useRoomSocket(
		roomId,
		userId,
		displayName,
		canConnect,
	)

	useEffect(() => {
		if (!userId || !roomId) return

		let cancelled = false
		setCanConnect(false)

		void (async () => {
			const error = await joinRoom({ data: { roomId, redirect: false } })
			if (cancelled) return
			if (error) {
				setJoinError(error)
				setCanConnect(false)
				return
			}
			setJoinError(null)
			setCanConnect(true)
		})()

		return () => {
			cancelled = true
		}
	}, [userId, roomId, joinRoom])

	if (!session) {
		return (
			<div className="flex min-h-screen items-center justify-center bg-game-ocean text-primary-foreground">
				<Link to="/" className="text-primary hover:underline">
					Sign in to join
				</Link>
			</div>
		)
	}

	const phase = publicState?.phase ?? "lobby"
	const inLobby = phase === "lobby"
	const roomName = publicState?.name ?? roomId
	const errorMessage = formatAppError(lastError)

	const errors =
		joinError || errorMessage ? (
			<>
				{joinError && (
					<div className="text-destructive-foreground rounded-lg border border-destructive bg-destructive/20 p-3 text-sm">
						{joinError}
					</div>
				)}
				{errorMessage && (
					<div className="text-destructive-foreground rounded-lg border border-destructive bg-destructive/20 p-3 text-sm">
						{errorMessage}
					</div>
				)}
			</>
		) : undefined

	if (inLobby) {
		return (
			<RoomLobbyLayout roomName={roomName} connected={connected} errors={errors}>
				<RoomLobbyView publicState={publicState} userId={userId} sendAction={sendAction} />
			</RoomLobbyLayout>
		)
	}

	return (
		<RoomGameView
			roomName={roomName}
			connected={connected}
			userId={userId}
			publicState={publicState}
			privateState={privateState}
			sendAction={sendAction}
			errors={errors}
		/>
	)
}
