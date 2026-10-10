import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { toast } from "sonner"
import { roomBootstrapQueryKey, roomBootstrapQueryOptions } from "@/frontend/queries/room-bootstrap"
import { formatThrownError } from "@/shared/rpc/presentation"

export function useRoomBootstrap(roomId: string, enabled: boolean) {
	const queryClient = useQueryClient()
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
		toast.error(formatThrownError(query.error))
	}, [query.isError, query.error])

	useEffect(() => {
		return () => {
			queryClient.removeQueries({ queryKey: roomBootstrapQueryKey(roomId) })
		}
	}, [roomId, queryClient])

	return query
}
