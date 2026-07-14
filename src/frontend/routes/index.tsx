import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { LobbyHeader } from "@/frontend/components/lobby/lobby-header"
import { PublicRoomsTable } from "@/frontend/components/lobby/public-rooms-table"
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

	const canInteract = isReady && !!identity

	const handleCreate = () => {
		if (!identity) return
		createRoomMutation.mutate({})
	}

	const handleJoin = (roomId: string) => {
		if (!identity) return
		void navigate({ to: "/room/$roomId", params: { roomId } })
	}

	return (
		<div className="page-atmosphere min-h-screen">
			<LobbyHeader identityState={identityState} />

			<main className="mx-auto max-w-5xl animate-page-enter px-4 py-8 sm:px-6 sm:py-10">
				<div className="mb-8 max-w-2xl">
					<p className="text-sm font-medium tracking-wide text-primary uppercase">Lobby</p>
					<h1 className="mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Find a game</h1>
					<p className="mt-2 text-muted-foreground">
						Browse open rooms, create a match, or join with a room code.
					</p>
				</div>

				<PublicRoomsTable
					rooms={rooms}
					connected={lobbyConnected}
					canInteract={canInteract}
					creating={createRoomMutation.isPending}
					onCreate={handleCreate}
					onJoin={handleJoin}
				/>
			</main>
		</div>
	)
}
