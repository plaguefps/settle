import type { ClaimMode } from "@/shared/game/protocol/claim-mode"
import type { RoomRef } from "@/shared/game/protocol/notifications"
import type { RoomId } from "@/shared/types/ids"

export type ClaimRoomInput = {
	activeRoom: RoomRef | null
	roomId: RoomId
	roomName: string
	mode: ClaimMode
}

export type ClaimRoomDecision =
	| { action: "keep"; activeRoom: RoomRef }
	| { action: "set"; activeRoom: RoomRef; leaveRoomId: RoomId | null }
	| { action: "reject"; activeRoom: RoomRef }

/**
 * Decides how to update active-room membership for a claim attempt.
 * Side effects (forceLeave) are applied by the caller when `leaveRoomId` is set.
 */
export function resolveClaimRoom(input: ClaimRoomInput): ClaimRoomDecision {
	const { activeRoom, roomId, roomName, mode } = input
	const next: RoomRef = { roomId, roomName }

	if (activeRoom && activeRoom.roomId === roomId) {
		return { action: "keep", activeRoom }
	}

	if (activeRoom && mode === "exclusive") {
		return { action: "reject", activeRoom }
	}

	return {
		action: "set",
		activeRoom: next,
		leaveRoomId: activeRoom?.roomId ?? null,
	}
}
