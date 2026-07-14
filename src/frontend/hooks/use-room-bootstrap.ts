import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef } from "react"
import { toast } from "sonner"
import { useClaimConflictMode } from "@/frontend/hooks/use-claim-conflict-retry"
import { useOnChange } from "@/frontend/hooks/use-on-change"
import { roomBootstrapQueryOptions } from "@/frontend/queries/room-bootstrap"
import { formatThrownError } from "@/shared/rpc/presentation"

/** Joins a room over HTTP and loads the viewer snapshot when identity is ready. */
export function useRoomBootstrap(roomId: string, enabled: boolean) {
	const { mode, presentClaimConflict } = useClaimConflictMode(roomId)
	const shownErrorRef = useRef<unknown>(null)
	const query = useQuery({
		...roomBootstrapQueryOptions(roomId, mode),
		enabled: enabled && !!roomId,
	})

	useOnChange(roomId, () => {
		shownErrorRef.current = null
	})

	useEffect(() => {
		if (!query.isError || query.error === shownErrorRef.current) return
		shownErrorRef.current = query.error

		if (
			presentClaimConflict(query.error, () => {
				shownErrorRef.current = null
			})
		) {
			return
		}

		toast.error(formatThrownError(query.error))
	}, [query.isError, query.error, presentClaimConflict])

	return query
}
