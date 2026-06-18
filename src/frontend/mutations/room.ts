import { useMutation } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import { formatThrownError } from "@/shared/rpc/presentation"
import { createRoomFn } from "@/shared/server-functions/room"

/** Creates a room and navigates to it on success. */
export function useCreateRoomMutation() {
	const navigate = useNavigate()

	return useMutation({
		mutationFn: () => createRoomFn(),
		onSuccess: roomId => {
			void navigate({ to: "/room/$roomId", params: { roomId } })
		},
		onError: error => {
			toast.error(formatThrownError(error))
		},
	})
}
