import type { ClaimMode } from "@/shared/game/protocol"
import { joinRoomBootstrapFn } from "@/shared/server-functions/room"

export const roomBootstrapQueryKey = (roomId: string, mode: ClaimMode = "exclusive") =>
	["room-bootstrap", roomId, mode] as const

export const roomBootstrapQueryOptions = (roomId: string, mode: ClaimMode = "exclusive") => ({
	queryKey: roomBootstrapQueryKey(roomId, mode),
	queryFn: () => joinRoomBootstrapFn({ data: { roomId, mode } }),
	staleTime: Number.POSITIVE_INFINITY,
	retry: false,
})
