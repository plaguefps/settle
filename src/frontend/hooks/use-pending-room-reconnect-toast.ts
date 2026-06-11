import { useNavigate } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import { toast } from "sonner"
import { useUserSocket } from "@/frontend/hooks/use-room-socket"

const RECONNECT_TOAST_ID = "pending-room-reconnect"

/** Shows a persistent reconnect toast while the user has a reserved pending room. */
export function usePendingRoomReconnectToast() {
	const navigate = useNavigate()
	const { pendingRoom } = useUserSocket()
	const dismissedPendingRoomIdRef = useRef<string | null>(null)

	useEffect(() => {
		if (!pendingRoom?.roomId) {
			dismissedPendingRoomIdRef.current = null
			toast.dismiss(RECONNECT_TOAST_ID)
			return
		}

		if (dismissedPendingRoomIdRef.current === pendingRoom.roomId) {
			return
		}

		const { roomId, roomName } = pendingRoom

		toast.info(`Disconnected from ${roomName}`, {
			id: RECONNECT_TOAST_ID,
			description: "Your seat is still reserved. Reconnect to continue playing.",
			duration: Number.POSITIVE_INFINITY,
			action: {
				label: "Reconnect",
				onClick: () => {
					void navigate({
						to: "/room/$roomId",
						params: { roomId },
					})
				},
			},
			onDismiss: () => {
				dismissedPendingRoomIdRef.current = roomId
			},
		})
	}, [pendingRoom, navigate])
}
