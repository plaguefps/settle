import { TaggedError } from "better-result"

export class NotInRoomError extends TaggedError("NotInRoomError")<{
	roomId: string
	userId: string
	message: string
}>() {}

export class InvalidReconnectTokenError extends TaggedError("InvalidReconnectTokenError")<{
	message: string
}>() {}

export class RateLimitError extends TaggedError("RateLimitError")<{
	message: string
}>() {}

export type RoomError = NotInRoomError | InvalidReconnectTokenError | RateLimitError
