import { TaggedError } from "better-result"

export class RoomFullError extends TaggedError("RoomFullError")<{
	roomId: string
	maxPlayers: number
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
}>() {}

export class MinPlayersError extends TaggedError("MinPlayersError")<{
	current: number
	minimum: number
}>() {}

export type LobbyError =
	| RoomFullError
	| NotHostError
	| NotReadyError
	| InvalidSettingsError
	| RoomNotFoundError
	| MinPlayersError
