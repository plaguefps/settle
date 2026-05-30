import { TaggedError } from "better-result"

/** Room has reached the player cap and cannot accept joins. */
export class RoomFullError extends TaggedError("RoomFullError")<{
	roomId: string
	maxPlayers: number
	message: string
}>() {}

/** Match has left the lobby phase and no longer accepts new players. */
export class RoomNotJoinableError extends TaggedError("RoomNotJoinableError")<{
	roomId: string
	phase: string
	message: string
}>() {}

/** Player was kicked and is blocked from rejoining this room. */
export class PlayerBannedFromRoomError extends TaggedError("PlayerBannedFromRoomError")<{
	roomId: string
	message: string
}>() {}

/** Only the room host may perform this action. */
export class NotHostError extends TaggedError("NotHostError")<{
	message: string
}>() {}

/** Player must mark ready before the host can start. */
export class NotReadyError extends TaggedError("NotReadyError")<{
	message: string
}>() {}

/** Room settings field failed validation. */
export class InvalidSettingsError extends TaggedError("InvalidSettingsError")<{
	field: string
	message: string
}>() {}

/** No room exists with the given id. */
export class RoomNotFoundError extends TaggedError("RoomNotFoundError")<{
	roomId: string
	message: string
}>() {}

/** Not enough seated players to start the game. */
export class MinPlayersError extends TaggedError("MinPlayersError")<{
	current: number
	minimum: number
	message: string
}>() {}

/** Builds a {@link RoomNotFoundError} for `roomId`. */
export function roomNotFoundError(roomId: string): RoomNotFoundError {
	return new RoomNotFoundError({
		roomId,
		message: `Room ${roomId} was not found`,
	})
}

/** Builds a {@link RoomFullError} when the seat cap is reached. */
export function roomFullError(roomId: string, maxPlayers: number): RoomFullError {
	return new RoomFullError({
		roomId,
		maxPlayers,
		message: `Room is full (${maxPlayers} players max)`,
	})
}

/** Builds a {@link MinPlayersError} when start is attempted too early. */
export function minPlayersError(current: number, minimum: number): MinPlayersError {
	return new MinPlayersError({
		current,
		minimum,
		message: `Need at least ${minimum} players to start (currently ${current})`,
	})
}

/** Builds a {@link RoomNotJoinableError} for a match already in progress. */
export function roomNotJoinableError(roomId: string, phase: string): RoomNotJoinableError {
	return new RoomNotJoinableError({
		roomId,
		phase,
		message: `Cannot join: the game has already started (${phase})`,
	})
}

/** Builds a {@link PlayerBannedFromRoomError} after a kick. */
export function playerBannedFromRoomError(roomId: string): PlayerBannedFromRoomError {
	return new PlayerBannedFromRoomError({
		roomId,
		message: "You were removed from this room and cannot rejoin",
	})
}

/** Union of lobby and room-listing errors. */
export type LobbyError =
	| RoomFullError
	| RoomNotJoinableError
	| PlayerBannedFromRoomError
	| NotHostError
	| NotReadyError
	| InvalidSettingsError
	| RoomNotFoundError
	| MinPlayersError
