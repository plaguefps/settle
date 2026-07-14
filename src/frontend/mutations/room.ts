import type { ClaimMode } from "@/shared/game/protocol"
import { useMutation } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import { usePresentClaimConflict } from "@/frontend/hooks/use-claim-conflict-retry"
import { formatThrownError } from "@/shared/rpc/presentation"
import { createRoomFn } from "@/shared/server-functions/room"

/** Creates a room and navigates to it on success. */
export function useCreateRoomMutation() {
	const navigate = useNavigate()
	const presentConflict = usePresentClaimConflict()

	const mutation = useMutation({
		mutationFn: (input?: { mode?: ClaimMode }) =>
			createRoomFn({ data: { mode: input?.mode ?? "exclusive" } }),
		onSuccess: roomId => {
			void navigate({ to: "/room/$roomId", params: { roomId } })
		},
		onError: (error, variables) => {
			if (
				presentConflict(error, variables?.mode === "override", () => {
					mutation.mutate({ mode: "override" })
				})
			) {
				return
			}
			toast.error(formatThrownError(error))
		},
	})

	return mutation
}
