import { createFileRoute } from "@tanstack/react-router"
import { useServerFn } from "@tanstack/react-start"
import { useEffect, useRef, useState } from "react"
import { RoomGameView } from "@/frontend/components/game-room/room-game-view"
import { RoomLobbyLayout } from "@/frontend/components/game-room/room-lobby-layout"
import { RoomLobbyView } from "@/frontend/components/game-room/room-lobby-view"
import { usePlayerIdentity } from "@/frontend/hooks/use-player-identity"
import { useRoomSocket } from "@/frontend/hooks/use-room-socket"
import { formatAppError } from "@/shared/errors/game"
import { getRoomSnapshotFn, joinRoomFn } from "@/shared/server-functions/room"

/** Route. */
export const Route = createFileRoute("/room/$roomId")({
	component: RoomPage,
})

function RoomPage() {
	const { roomId } = Route.useParams()
	const { identity, isReady } = usePlayerIdentity()
	const joinRoom = useServerFn(joinRoomFn)
	const getRoomSnapshot = useServerFn(getRoomSnapshotFn)
	const joinRoomRef = useRef(joinRoom)
	const getRoomSnapshotRef = useRef(getRoomSnapshot)
	joinRoomRef.current = joinRoom
	getRoomSnapshotRef.current = getRoomSnapshot
	const [joinError, setJoinError] = useState<string | null>(null)
	const [canConnect, setCanConnect] = useState(false)
	const {
		publicState,
		privateState,
		connected,
		lastError,
		sendAction,
		setPublicState,
		setPrivateState,
	} = useRoomSocket(roomId, canConnect)

	useEffect(() => {
		if (!roomId || !isReady || !identity?.userId) return

		let cancelled = false
		setCanConnect(false)

		void (async () => {
			const error = await joinRoomRef.current({ data: { roomId, redirect: false } })
			if (cancelled) return
			if (error) {
				setJoinError(error)
				setCanConnect(false)
				return
			}
			try {
				const snapshot = await getRoomSnapshotRef.current({ data: { roomId } })
				if (cancelled) return
				setPublicState(snapshot.publicState)
				setPrivateState(snapshot.privateState)
			} catch {
				if (cancelled) return
				setJoinError("Room not found")
				setCanConnect(false)
				return
			}

			setJoinError(null)
			setCanConnect(true)
		})()

		return () => {
			cancelled = true
		}
	}, [roomId, isReady, identity?.userId, setPublicState, setPrivateState])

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
