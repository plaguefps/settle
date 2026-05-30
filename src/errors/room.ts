import { TaggedError } from "better-result"

/** User is not seated in the requested room. */
export class NotInRoomError extends TaggedError("NotInRoomError")<{
	roomId: string
	userId: string
	message: string
}>() {}

/** WebSocket reconnect token is missing or invalid. */
export class InvalidReconnectTokenError extends TaggedError("InvalidReconnectTokenError")<{
	message: string
}>() {}

/** Client exceeded allowed request rate for room operations. */
export class RateLimitError extends TaggedError("RateLimitError")<{
	message: string
}>() {}

/** Union of room session and connection errors. */
export type RoomError = NotInRoomError | InvalidReconnectTokenError | RateLimitError
