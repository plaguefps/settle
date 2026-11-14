import { SeatId } from "@settle/game-engine"
import { Schema } from "effect"

/** Unanchored pattern of a room code, shared with the room routes. */
export const roomCodePattern = "[a-z2-7]{26}"

/** 128 random bits in lowercase RFC 4648 base32, without padding. */
export const RoomCode = Schema.String.check(Schema.isPattern(new RegExp(`^${roomCodePattern}$`)))

export type RoomCode = typeof RoomCode.Type

/** Seat secrets are 256 random bits in lowercase hex. The room stores only their SHA-256. */
export const SeatSecret = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))

export type SeatSecret = typeof SeatSecret.Type

/** Name of the per-room seat cookie. Its path is the room's scope. */
export const seatCookie = "settle-seat"

/**
 * Paths built by hand: the seat cookie's scope and the socket upgrade, which
 * are not `RoomsApi` endpoints.
 */
export const roomPaths = {
	scope: (code: RoomCode) => `/api/rooms/${code}`,
	socket: (code: RoomCode) => `/api/rooms/${code}/socket`,
} as const

/** `RoomsApi` create succeeds with the new code and seat A, which hosts the room. */
export const CreatedRoom = Schema.Struct({ code: RoomCode, seat: SeatId })

export type CreatedRoom = typeof CreatedRoom.Type

/** `RoomsApi` claim body. */
export const ClaimSeat = Schema.Struct({ seat: SeatId })

export type ClaimSeat = typeof ClaimSeat.Type

export const ClaimedSeat = Schema.Struct({ code: RoomCode, seat: SeatId })

export type ClaimedSeat = typeof ClaimedSeat.Type

/** Body of every refused room request. */
export const RoomRefusal = Schema.Struct({
	kind: Schema.Literals([
		"no-room",
		"room-exists",
		"seat-taken",
		"started",
		"malformed",
		"forbidden-origin",
		"no-seat",
		"not-found",
		"room-unavailable",
		"ambiguous-seat",
	]),
})

export type RoomRefusal = typeof RoomRefusal.Type
