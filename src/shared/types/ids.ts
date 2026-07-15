import { Exit } from "effect"
import * as S from "effect/Schema"
import { v7 as uuidv7 } from "uuid"

/** Mints a new UUIDv7 string. */
export function createUuid(): string {
	return uuidv7()
}

/** Room identifier (Durable Object name and game container). */
export const RoomIdSchema = S.String.pipe(S.brand("RoomId"))
export type RoomId = typeof RoomIdSchema.Type

/** Authenticated, guest, or bot seat identity. */
export const UserIdSchema = S.String.pipe(S.brand("UserId"))
export type UserId = typeof UserIdSchema.Type

/** WebSocket RPC correlation id. */
export const RequestIdSchema = S.String.pipe(S.brand("RequestId"))
export type RequestId = typeof RequestIdSchema.Type

/** Open or historical trade offer identity. */
export const TradeOfferIdSchema = S.String.pipe(S.brand("TradeOfferId"))
export type TradeOfferId = typeof TradeOfferIdSchema.Type

/** Development card instance in a player's hand. */
export const DevCardIdSchema = S.String.pipe(S.brand("DevCardId"))
export type DevCardId = typeof DevCardIdSchema.Type

/** WebSocket reconnect deduplication token. */
export const ReconnectTokenSchema = S.String.pipe(S.brand("ReconnectToken"))
export type ReconnectToken = typeof ReconnectTokenSchema.Type

export const decodeUserId = S.decodeUnknownExit(UserIdSchema)
export const decodeRoomId = S.decodeUnknownExit(RoomIdSchema)
export const decodeReconnectToken = S.decodeUnknownExit(ReconnectTokenSchema)

export function decodeUserIdOrNull(value: string): UserId | null {
	const exit = decodeUserId(value)
	return Exit.isSuccess(exit) ? exit.value : null
}

export function decodeReconnectTokenOrNull(value: string): ReconnectToken | null {
	const exit = decodeReconnectToken(value)
	return Exit.isSuccess(exit) ? exit.value : null
}

/** Constructs a branded room id from a string via schema validation. */
export function asRoomId(value: string): RoomId {
	return RoomIdSchema.make(value)
}

/** Constructs a branded user id from a string via schema validation. */
export function asUserId(value: string): UserId {
	return UserIdSchema.make(value)
}

/** Constructs a branded request id from a string via schema validation. */
export function asRequestId(value: string): RequestId {
	return RequestIdSchema.make(value)
}

/** Constructs a branded trade offer id from a string via schema validation. */
export function asTradeOfferId(value: string): TradeOfferId {
	return TradeOfferIdSchema.make(value)
}

/** Constructs a branded development card id from a string via schema validation. */
export function asDevCardId(value: string): DevCardId {
	return DevCardIdSchema.make(value)
}

/** Constructs a branded reconnect token from a string via schema validation. */
export function asReconnectToken(value: string): ReconnectToken {
	return ReconnectTokenSchema.make(value)
}

/** Mints a new short room id for a Durable Object instance. */
export function createRoomId(): RoomId {
	// UUIDv7's leading hex is timestamp-only; use the random suffix so rapid creates don't collide.
	return asRoomId(createUuid().replaceAll("-", "").slice(-8))
}

/** Mints a new trade offer id. */
export function createTradeOfferId(): TradeOfferId {
	return asTradeOfferId(createUuid())
}

/** Mints a new development card instance id. */
export function createDevCardId(): DevCardId {
	return asDevCardId(createUuid())
}

/** Mints a new WebSocket reconnect token. */
export function createReconnectToken(): ReconnectToken {
	return asReconnectToken(createUuid())
}

/** Mints a new WebSocket request correlation id. */
export function createRequestId(): RequestId {
	return asRequestId(createUuid())
}
