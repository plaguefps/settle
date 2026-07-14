import type { RoomId } from "@/shared/types/ids"
import { toast } from "sonner"
import { getAlreadyInAnotherRoomError } from "@/shared/rpc/presentation"

const CONFLICT_TOAST_ID = "already-in-another-room"

export type AlreadyInRoomConflict = {
	roomId: RoomId
	roomName: string
}

/** Shows Stay / Override toast when create/join hits an active-room conflict. */
export function showAlreadyInRoomConflictToast(
	conflict: AlreadyInRoomConflict,
	handlers: {
		onStay: () => void
		onOverride: () => void
	},
) {
	toast.warning(`You're already in ${conflict.roomName}`, {
		id: CONFLICT_TOAST_ID,
		description: "Stay in that room, or override to leave it and continue here.",
		duration: Number.POSITIVE_INFINITY,
		action: {
			label: "Override",
			onClick: () => {
				toast.dismiss(CONFLICT_TOAST_ID)
				handlers.onOverride()
			},
		},
		cancel: {
			label: "Stay",
			onClick: () => {
				toast.dismiss(CONFLICT_TOAST_ID)
				handlers.onStay()
			},
		},
	})
}

/**
 * If `error` is an already-in-room conflict and Override was not already attempted,
 * shows the Stay/Override toast and returns true.
 */
export function presentAlreadyInRoomConflict(
	error: unknown,
	hadOverride: boolean,
	handlers: {
		onStay: (conflict: AlreadyInRoomConflict) => void
		onOverride: () => void
	},
): boolean {
	const conflict = getAlreadyInAnotherRoomError(error)
	if (!conflict || hadOverride) return false
	showAlreadyInRoomConflictToast(conflict, {
		onStay: () => handlers.onStay(conflict),
		onOverride: handlers.onOverride,
	})
	return true
}

/** Navigates to the room named by an already-in-room conflict. */
export function stayInConflictRoom(
	navigate: (opts: { to: "/room/$roomId"; params: { roomId: string } }) => unknown,
	conflict: AlreadyInRoomConflict,
) {
	void navigate({ to: "/room/$roomId", params: { roomId: conflict.roomId } })
}
