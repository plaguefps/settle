import { SeatId } from "@settle/game-engine"
import { Schema } from "effect"

/** 128 random bits in lowercase RFC 4648 base32, without padding. */
export const RoomCode = Schema.String.check(Schema.isPattern(/^[a-z2-7]{26}$/))

export type RoomCode = typeof RoomCode.Type

/** Seat secrets are 256 random bits in lowercase hex. The room stores only their SHA-256. */
export const SeatSecret = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/))

export type SeatSecret = typeof SeatSecret.Type

/** Name of the per-room seat cookie. Its path is the room's scope. */
export const seatCookie = "settle-seat"

export const roomPaths = {
	create: "/api/rooms",
	scope: (code: RoomCode) => `/api/rooms/${code}`,
	seats: (code: RoomCode) => `/api/rooms/${code}/seats`,
	socket: (code: RoomCode) => `/api/rooms/${code}/socket`,
} as const

/** `POST /api/rooms` succeeds with the new code and seat A, which hosts the room. */
export const CreatedRoom = Schema.Struct({ code: RoomCode, seat: SeatId })

export type CreatedRoom = typeof CreatedRoom.Type

/** `POST /api/rooms/<code>/seats` body. */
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
