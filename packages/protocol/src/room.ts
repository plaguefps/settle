// oxlint-disable effecttsgo/unstable-api-usage -- Url parses socket request URLs safely; marked unstable in effect 4.2.1.
import { SeatId } from "@settle/game-engine"
import { Effect, Result, Schema } from "effect"
import * as Url from "effect/http/Url"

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
	/** The socket upgrade with the {@link joinQuery} marker. */
	join: (code: RoomCode) => `/api/rooms/${code}/socket?${joinQuery.name}=${joinQuery.value}`,
} as const

/**
 * The socket URL query a client adds only when its player chose to join: the
 * first socket after a page load, and Join again, with each retry of either
 * until it opens. Only a socket that carries it takes an absent seat back from
 * the bot; an absent seat's socket without it is closed for inactivity, so a
 * tab that reconnects after a drop never reclaims its seat. It carries no
 * authority: the seat cookie names the seat.
 */
export const joinQuery = { name: "join", value: "1" } as const

/** Whether a socket request URL, absolute or a path, carries the {@link joinQuery} marker. */
export const joinRequested = (url: string) =>
	Result.match(Url.fromString(url, "http://room"), {
		onFailure: () => false,
		onSuccess: parsed => parsed.searchParams.get(joinQuery.name) === joinQuery.value,
	})

/** `RoomsApi` create succeeds with the new code and seat A, which hosts the room. */
export const CreatedRoom = Schema.Struct({ code: RoomCode, seat: SeatId })

export type CreatedRoom = typeof CreatedRoom.Type

/**
 * `RoomsApi` claim body. `heldOnly` asks only for the seat this browser's
 * cookie already holds: the room then answers `no-seat` rather than give it
 * another one.
 */
export const ClaimSeat = Schema.Struct({
	seat: SeatId,
	heldOnly: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
})

export type ClaimSeat = typeof ClaimSeat.Type

export const ClaimedSeat = Schema.Struct({ code: RoomCode, seat: SeatId })

export type ClaimedSeat = typeof ClaimedSeat.Type

/** Body of every refused room request. */
export const RoomRefusal = Schema.Struct({
	kind: Schema.Literals([
		"no-room",
		"room-exists",
		"seat-taken",
		/** The game has no seat to join: it has no bot, or it is over. */
		"started",
		/** The only bot is the one whose turn or placement it is. Its seat can be joined once that ends. */
		"bot-turn",
		"malformed",
		"forbidden-origin",
		"no-seat",
		"not-found",
		"room-unavailable",
		"ambiguous-seat",
	]),
})

export type RoomRefusal = typeof RoomRefusal.Type
