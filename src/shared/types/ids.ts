import * as S from "effect/Schema"

/** Room identifier (Durable Object name and game container). */
export const RoomIdSchema = S.String.pipe(S.brand("RoomId"))
export type RoomId = typeof RoomIdSchema.Type

/** Authenticated, guest, or bot seat identity. */
export const UserIdSchema = S.String.pipe(S.brand("UserId"))
export type UserId = typeof UserIdSchema.Type

/** In-game player reference (same runtime value as {@link UserId}). */
export const PlayerIdSchema = S.String.pipe(S.brand("PlayerId"))
export type PlayerId = typeof PlayerIdSchema.Type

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

/** Trusted boundary: value already validated or minted locally. */
export function asRoomId(value: string): RoomId {
	return value as RoomId
}

/** Trusted boundary: value already validated or minted locally. */
export function asUserId(value: string): UserId {
	return value as UserId
}

/** Trusted boundary: value already validated or minted locally. */
export function asPlayerId(value: string | UserId): PlayerId {
	return value as PlayerId
}

/** Trusted boundary: value already validated or minted locally. */
export function asRequestId(value: string): RequestId {
	return value as RequestId
}

/** Trusted boundary: value already validated or minted locally. */
export function asTradeOfferId(value: string): TradeOfferId {
	return value as TradeOfferId
}

/** Trusted boundary: value already validated or minted locally. */
export function asDevCardId(value: string): DevCardId {
	return value as DevCardId
}

/** Trusted boundary: value already validated or minted locally. */
export function asReconnectToken(value: string): ReconnectToken {
	return value as ReconnectToken
}

/** Mints a new short room id for a Durable Object instance. */
export function createRoomId(): RoomId {
	return asRoomId(crypto.randomUUID().slice(0, 8))
}

/** Mints a new trade offer id. */
export function createTradeOfferId(): TradeOfferId {
	return asTradeOfferId(crypto.randomUUID())
}

/** Mints a new development card instance id. */
export function createDevCardId(): DevCardId {
	return asDevCardId(crypto.randomUUID())
}

/** Mints a new WebSocket reconnect token. */
export function createReconnectToken(): ReconnectToken {
	return asReconnectToken(crypto.randomUUID())
}

/** Mints a new WebSocket request correlation id. */
export function createRequestId(): RequestId {
	return asRequestId(crypto.randomUUID())
}

/** Converts a seat identity to an in-game player reference. */
export function userIdToPlayerId(userId: UserId): PlayerId {
	return asPlayerId(userId)
}

/** Converts an in-game player reference back to seat identity. */
export function playerIdToUserId(playerId: PlayerId): UserId {
	return asUserId(playerId)
}
