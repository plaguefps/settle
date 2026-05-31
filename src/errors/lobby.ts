import * as S from "effect/Schema"
import { GamePhaseSchema } from "@/game/types"

export const RoomId = S.String.pipe(S.brand("RoomId"))
export type RoomId = typeof RoomId.Type
export const UserId = S.String.pipe(S.brand("UserId"))
export type UserId = typeof UserId.Type

/** Represents every way a room can be not joinable. */
export class RoomNotJoinableError extends S.TaggedErrorClass<RoomNotJoinableError>()(
	"RoomNotJoinableError",
	{
		roomId: RoomId,
		playerId: UserId,
		roomName: S.String,
		phase: GamePhaseSchema,
		currentPlayers: S.optional(S.Int),
		maxPlayers: S.optional(S.Int),
		bannedUserId: S.optional(UserId),
	},
) {
	override get message() {
		if (this.phase !== "lobby") {
			return `${this.roomName} (ID: ${this.roomId}) game has already started and cannot be joined in progress.`
		}

		if (this.playerId === this.bannedUserId) {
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
) {}

/** No room exists with the given id. */
export class RoomNotFoundError extends S.TaggedErrorClass<RoomNotFoundError>()(
	"RoomNotFoundError",
	{
		roomId: S.String,
	},
) {
	override get message() {
		return `Room: ${this.roomId} was not found`
	}
}
