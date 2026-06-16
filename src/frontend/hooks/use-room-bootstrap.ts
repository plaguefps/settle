import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { toast } from "sonner"
import { roomBootstrapQueryOptions } from "@/frontend/queries/room-bootstrap"

/** Joins a room over HTTP and loads the viewer snapshot when identity is ready. */
export function useRoomBootstrap(roomId: string, enabled: boolean) {
	const shownErrorRef = useRef<unknown>(null)
	const query = useQuery({
		...roomBootstrapQueryOptions(roomId),
		enabled: enabled && !!roomId,
	})

	useEffect(() => {
		shownErrorRef.current = null
	}, [roomId])

	useEffect(() => {
		if (!query.isError || query.error === shownErrorRef.current) return
		shownErrorRef.current = query.error
		toast.error(query.error instanceof Error ? query.error.message : "Room not found")
	}, [query.isError, query.error])

	return query
}
