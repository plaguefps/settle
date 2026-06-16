import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { LobbyHeader } from "@/frontend/components/lobby/lobby-header"
import { Button } from "@/frontend/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card"
import { usePendingRoomReconnectToast } from "@/frontend/hooks/use-pending-room-reconnect-toast"
import { usePlayerIdentity } from "@/frontend/hooks/use-player-identity"
import { usePublicRooms } from "@/frontend/hooks/use-public-rooms"
import { useCreateRoomMutation } from "@/frontend/mutations/room"
import { listPublicRoomsFn } from "@/shared/server-functions/room"

/** Route. */
export const Route = createFileRoute("/")({
	loader: async () => {
		const rooms = await listPublicRoomsFn()
		return { rooms }
	},
	component: LobbyPage,
})

function LobbyPage() {
	const { rooms: loaderRooms } = Route.useLoaderData()
	const identityState = usePlayerIdentity()
	const { identity, isReady } = identityState
	const navigate = useNavigate()
	const { rooms, connected: lobbyConnected } = usePublicRooms(loaderRooms)
	const createRoomMutation = useCreateRoomMutation()

	usePendingRoomReconnectToast()

	const handleCreate = () => {
		if (!identity) return
		createRoomMutation.mutate()
	}

	const handleJoin = (roomId: string) => {
		if (!identity) return
		void navigate({ to: "/room/$roomId", params: { roomId } })
	}

	return (
		<div className="min-h-screen bg-background">
			<LobbyHeader identityState={identityState} />

			<div className="mx-auto max-w-4xl space-y-8 px-4 py-6 sm:px-8">
				<Card>
					<CardHeader>
						<CardTitle>Create Room</CardTitle>
					</CardHeader>
					<CardContent className="space-y-4">
						<Button
							type="button"
							onClick={handleCreate}
							disabled={!isReady || !identity || createRoomMutation.isPending}
						>
							Create Room
						</Button>
					</CardContent>
				</Card>

				<Card>
					<CardHeader className="flex flex-row items-center justify-between">
						<CardTitle>Public Rooms</CardTitle>
						{!lobbyConnected && (
							<span className="text-xs text-muted-foreground">Reconnecting…</span>
						)}
					</CardHeader>
					<CardContent>
						{rooms.length === 0 ? (
							<p className="text-muted-foreground">No public rooms available</p>
						) : (
							<ul className="space-y-3">
								{rooms.map(room => (
									<li
										key={room.roomId}
										className="flex items-center justify-between rounded-lg border p-4"
									>
										<div>
											<p className="font-medium">{room.name}</p>
											<p className="text-sm text-muted-foreground">
												Host: {room.hostName} · {room.playerCount}/{room.maxPlayers} players
											</p>
										</div>
										<Button
											type="button"
											onClick={() => handleJoin(room.roomId)}
											disabled={!isReady || !identity || room.playerCount >= room.maxPlayers}
										>
											Join
										</Button>
									</li>
								))}
							</ul>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	)
}
