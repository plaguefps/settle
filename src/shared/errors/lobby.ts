import * as S from "effect/Schema"
import { GamePhaseSchema } from "@/shared/game/types"
import { RoomIdSchema, UserIdSchema } from "@/shared/types/ids"

/** Represents every way a room can be not joinable. */
export class RoomNotJoinableError extends S.TaggedErrorClass<RoomNotJoinableError>()(
	"RoomNotJoinableError",
	{
		roomId: RoomIdSchema,
		playerId: UserIdSchema,
		roomName: S.String,
		phase: GamePhaseSchema,
		currentPlayers: S.optional(S.Int),
		maxPlayers: S.optional(S.Int),
		bannedUserId: S.optional(UserIdSchema),
	},
) {
	override get message() {
		if (this.phase !== "lobby") {
			return `${this.roomName} (ID: ${this.roomId}) game has already started and cannot be joined in progress.`
		}

		if (this.bannedUserId !== undefined && this.playerId === this.bannedUserId) {
			return `You've been banned from ${this.roomName} and cannot rejoin.`
		}

		return `${this.roomName} (ID: ${this.roomId}) is currently full and cannot be joined.`
	}
}

/** Represents all the ways a game can fail to start. */
export class StartGameError extends S.TaggedErrorClass<StartGameError>()("StartGameError", {
	isHost: S.Boolean,
	currentPlayers: S.Int,
	requiredPlayers: S.Int,
}) {
	override get message() {
		if (!this.isHost) {
			return "Only the room host may start the game."
		}

		if (this.currentPlayers < this.requiredPlayers) {
			return `Not enough players (${this.currentPlayers}/${this.requiredPlayers}) to start the game.`
		}

		return "All players need to be ready to start the game."
	}
}

/** Room settings field failed validation. */
export class InvalidSettingsError extends S.TaggedErrorClass<InvalidSettingsError>()(
	"InvalidSettingsError",
	{
		field: S.String,
	},
) {
	override get message() {
		return `Invalid setting: ${this.field}`
	}
}

/** No room exists with the given id. */
export class RoomNotFoundError extends S.TaggedErrorClass<RoomNotFoundError>()(
	"RoomNotFoundError",
	{
		roomId: RoomIdSchema,
	},
) {
	override get message() {
		return `Room: ${this.roomId} was not found`
	}
}

/** Room has reached its player capacity. */
export class RoomFullError extends S.TaggedErrorClass<RoomFullError>()("RoomFullError", {
	roomId: RoomIdSchema,
	maxPlayers: S.Int,
}) {
	override get message() {
		return `Room ${this.roomId} is full (${this.maxPlayers} players).`
	}
}

/** Player was banned from the room lobby. */
export class PlayerBannedFromRoomError extends S.TaggedErrorClass<PlayerBannedFromRoomError>()(
	"PlayerBannedFromRoomError",
	{
		roomId: RoomIdSchema,
	},
) {
	override get message() {
		return `You have been banned from room ${this.roomId}.`
	}
}

/** Only the room host may perform this action. */
export class NotHostError extends S.TaggedErrorClass<NotHostError>()("NotHostError", {
	message: S.String,
}) {}

/** Not all players are ready to start. */
export class NotReadyError extends S.TaggedErrorClass<NotReadyError>()("NotReadyError", {
	message: S.String,
}) {}

/** Too few players to start the game. */
export class MinPlayersError extends S.TaggedErrorClass<MinPlayersError>()("MinPlayersError", {
	current: S.Int,
	required: S.Int,
}) {
	override get message() {
		return `Not enough players (${this.current}/${this.required}) to start the game.`
	}
}

/** User is already seated in a different room. */
export class AlreadyInAnotherRoomError extends S.TaggedErrorClass<AlreadyInAnotherRoomError>()(
	"AlreadyInAnotherRoomError",
	{
		roomId: RoomIdSchema,
		roomName: S.String,
	},
) {
	override get message() {
		return `You are already in ${this.roomName}. Leave or override to join another room.`
	}
}
