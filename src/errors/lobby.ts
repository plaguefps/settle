import { TaggedError } from "better-result"

export class RoomFullError extends TaggedError("RoomFullError")<{
	roomId: string
	maxPlayers: number
	message: string
}>() {}

export class RoomNotJoinableError extends TaggedError("RoomNotJoinableError")<{
	roomId: string
	phase: string
	message: string
}>() {}

export class PlayerBannedFromRoomError extends TaggedError("PlayerBannedFromRoomError")<{
	roomId: string
	message: string
}>() {}

export class NotHostError extends TaggedError("NotHostError")<{
	message: string
}>() {}

export class NotReadyError extends TaggedError("NotReadyError")<{
	message: string
}>() {}

export class InvalidSettingsError extends TaggedError("InvalidSettingsError")<{
	field: string
	message: string
}>() {}

export class RoomNotFoundError extends TaggedError("RoomNotFoundError")<{
	roomId: string
	message: string
}>() {}

export class MinPlayersError extends TaggedError("MinPlayersError")<{
	current: number
	minimum: number
	message: string
}>() {}

export function roomNotFoundError(roomId: string): RoomNotFoundError {
	return new RoomNotFoundError({
		roomId,
		message: `Room ${roomId} was not found`,
	})
}

export function roomFullError(roomId: string, maxPlayers: number): RoomFullError {
	return new RoomFullError({
		roomId,
		maxPlayers,
		message: `Room is full (${maxPlayers} players max)`,
	})
}

export function minPlayersError(current: number, minimum: number): MinPlayersError {
	return new MinPlayersError({
		current,
		minimum,
		message: `Need at least ${minimum} players to start (currently ${current})`,
	})
}

export function roomNotJoinableError(roomId: string, phase: string): RoomNotJoinableError {
	return new RoomNotJoinableError({
		roomId,
		phase,
		message: `Cannot join: the game has already started (${phase})`,
	})
}

export function playerBannedFromRoomError(roomId: string): PlayerBannedFromRoomError {
	return new PlayerBannedFromRoomError({
		roomId,
		message: "You were removed from this room and cannot rejoin",
	})
}

export type LobbyError =
	| RoomFullError
	| RoomNotJoinableError
	| PlayerBannedFromRoomError
	| NotHostError
	| NotReadyError
	| InvalidSettingsError
	| RoomNotFoundError
	| MinPlayersError
