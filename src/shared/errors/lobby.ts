import * as S from "effect/Schema"
import { GamePhaseSchema } from "@/shared/game/types"
import { RoomIdSchema, UserIdSchema } from "@/shared/types/ids"

export class RoomNotJoinableError extends S.TaggedError<RoomNotJoinableError>()(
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

export class StartGameError extends S.TaggedError<StartGameError>()("StartGameError", {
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

export class InvalidSettingsError extends S.TaggedError<InvalidSettingsError>()(
	"InvalidSettingsError",
	{
		field: S.String,
	},
) {
	override get message() {
		return `Invalid setting: ${this.field}`
	}
}

export class RoomNotFoundError extends S.TaggedError<RoomNotFoundError>()("RoomNotFoundError", {
	roomId: RoomIdSchema,
}) {
	override get message() {
		return `Room: ${this.roomId} was not found`
	}
}

export class RoomFullError extends S.TaggedError<RoomFullError>()("RoomFullError", {
	roomId: RoomIdSchema,
	maxPlayers: S.Int,
}) {
	override get message() {
		return `Room ${this.roomId} is full (${this.maxPlayers} players).`
	}
}

export class PlayerBannedFromRoomError extends S.TaggedError<PlayerBannedFromRoomError>()(
	"PlayerBannedFromRoomError",
	{
		roomId: RoomIdSchema,
	},
) {
	override get message() {
		return `You have been banned from room ${this.roomId}.`
	}
}

export class NotHostError extends S.TaggedError<NotHostError>()("NotHostError", {
	message: S.String,
}) {}

export class NotReadyError extends S.TaggedError<NotReadyError>()("NotReadyError", {
	message: S.String,
}) {}

export class MinPlayersError extends S.TaggedError<MinPlayersError>()("MinPlayersError", {
	current: S.Int,
	required: S.Int,
}) {
	override get message() {
		return `Not enough players (${this.current}/${this.required}) to start the game.`
	}
}
