import { Exit } from "effect"
import * as S from "effect/Schema"
import { v7 as uuidv7 } from "uuid"

export function createUuid(): string {
	return uuidv7()
}

export const RoomIdSchema = S.String.pipe(S.brand("RoomId"))
export type RoomId = typeof RoomIdSchema.Type

export const UserIdSchema = S.String.pipe(S.brand("UserId"))
export type UserId = typeof UserIdSchema.Type

export const RequestIdSchema = S.String.pipe(S.brand("RequestId"))
export type RequestId = typeof RequestIdSchema.Type

export const TradeOfferIdSchema = S.String.pipe(S.brand("TradeOfferId"))
export type TradeOfferId = typeof TradeOfferIdSchema.Type

export const DevCardIdSchema = S.String.pipe(S.brand("DevCardId"))
export type DevCardId = typeof DevCardIdSchema.Type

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

export function asRoomId(value: string): RoomId {
	return RoomIdSchema.make(value)
}

export function asUserId(value: string): UserId {
	return UserIdSchema.make(value)
}

export function asRequestId(value: string): RequestId {
	return RequestIdSchema.make(value)
}

export function asTradeOfferId(value: string): TradeOfferId {
	return TradeOfferIdSchema.make(value)
}

export function asDevCardId(value: string): DevCardId {
	return DevCardIdSchema.make(value)
}

export function asReconnectToken(value: string): ReconnectToken {
	return ReconnectTokenSchema.make(value)
}

export function createRoomId(): RoomId {
	return asRoomId(createUuid())
}

export function createTradeOfferId(): TradeOfferId {
	return asTradeOfferId(createUuid())
}

export function createDevCardId(): DevCardId {
	return asDevCardId(createUuid())
}

export function createReconnectToken(): ReconnectToken {
	return asReconnectToken(createUuid())
}

export function createRequestId(): RequestId {
	return asRequestId(createUuid())
}
