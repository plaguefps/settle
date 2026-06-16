import { joinRoomBootstrapFn } from "@/shared/server-functions/room"

export const roomBootstrapQueryKey = (roomId: string) => ["room-bootstrap", roomId] as const

export const roomBootstrapQueryOptions = (roomId: string) => ({
	queryKey: roomBootstrapQueryKey(roomId),
	queryFn: () => joinRoomBootstrapFn({ data: { roomId } }),
	staleTime: Number.POSITIVE_INFINITY,
	retry: false,
})
