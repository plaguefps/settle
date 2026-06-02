import { Effect, Exit } from "effect"
import * as S from "effect/Schema"
import { InvalidActionError, PartialResourceHandSchema } from "@/errors/game"
import { RoomIdSchema, UserIdSchema } from "@/errors/lobby"
import { RoomSettingsSchema } from "@/game/state/game-schemas"
import {
	GamePhaseSchema,
	MAX_TURN_TIMER_SECONDS,
	MAX_VP_TO_WIN,
	MIN_TURN_TIMER_SECONDS,
	MIN_VP_TO_WIN,
	ResourceSchema,
} from "@/game/types"

export {
	BoardSnapshotSchema,
	GameLogEntrySchema,
	GamePublicStateSchema,
	LobbyPlayerSchema,
	PlayerPrivateStateSchema,
	PlayerPublicStateSchema,
	ProductionStockSchema,
	RoomSettingsSchema,
	type BoardSnapshot,
	type GameLogEntry,
	type GamePublicState,
	type PlayerPrivateState,
	type PlayerPublicState,
	type RoomSettings,
} from "@/game/state/game-schemas"

export const RequestIdSchema = S.String
export type RequestId = string

/** Wire format for every WebSocket frame (versioned envelope). */
export const MessagePayloadSchema = S.Struct({
	v: S.Literal(1),
	type: S.Literals(["action", "event", "error"]),
	name: S.String,
	payload: S.Unknown,
	requestId: RequestIdSchema.pipe(S.optionalKey),
})

/** Parsed {@link MessagePayloadSchema}. */
export type MessageEnvelope = typeof MessagePayloadSchema.Type

/** Row in the public room browser (no secrets). */
export const PublicRoomSchema = S.Struct({
	roomId: RoomIdSchema,
	name: S.String,
	hostName: S.String,
	playerCount: S.Int,
	maxPlayers: S.Int,
	settings: RoomSettingsSchema,
})

/** Inferred {@link PublicRoomSchema}. */
export type PublicRoom = typeof PublicRoomSchema.Type

/** Arguments for creating a new game room Durable Object. */
export type CreateRoomParams = {
	roomId: string
	name: string
	hostId: string
	hostName: string
}

/** POST body when a user joins an existing room. */
export type JoinRoomBody = {
	userId: string
	displayName: string
}

/** Payload sent to the public room list when a lobby opens. */
export const RegisterRoomBodySchema = S.Struct({
	roomId: RoomIdSchema,
	name: S.String,
	hostName: S.String,
	playerCount: S.Int,
	maxPlayers: S.Int,
	settings: RoomSettingsSchema,
})

/** Inferred {@link RegisterRoomBodySchema}. */
export type RegisterRoomBody = typeof RegisterRoomBodySchema.Type

/** Payload sent to remove a room from the public list. */
export type UnregisterRoomBody = {
	roomId: string
}

/** Room the user can return to after leaving the game WebSocket. */
export const PendingReconnectRoomSchema = S.Struct({
	roomId: RoomIdSchema,
	roomName: S.String,
})

/** Inferred {@link PendingReconnectRoomSchema}. */
export type PendingReconnectRoom = typeof PendingReconnectRoomSchema.Type

/** User-session notification pushed over the user WebSocket. */
export type NotifyBody =
	| { type: "room_disconnected"; payload: PendingReconnectRoom }
	| { type: "room_reconnected"; payload: { roomId: string } }
	| { type: "room_kicked"; payload: { roomId: string } }

/** Host settings patch (all fields optional). */
const PartialRoomSettingsSchema = S.Struct({
	victoryPoints: S.optionalKey(
		S.Int.check(S.isGreaterThanOrEqualTo(MIN_VP_TO_WIN), S.isLessThanOrEqualTo(MAX_VP_TO_WIN)),
	),
	turnTimerSeconds: S.optionalKey(
		S.Int.check(
			S.isGreaterThanOrEqualTo(MIN_TURN_TIMER_SECONDS),
			S.isLessThanOrEqualTo(MAX_TURN_TIMER_SECONDS),
		),
	),
})

/** All client-to-server game actions (discriminated on `type`). */
export const GameActionSchema = S.Union([
	S.Struct({ type: S.Literal("toggle_ready") }),
	S.Struct({ type: S.Literal("set_visibility"), public: S.Boolean }),
	S.Struct({ type: S.Literal("update_settings"), settings: PartialRoomSettingsSchema }),
	S.Struct({ type: S.Literal("kick_player"), playerId: UserIdSchema }),
	S.Struct({ type: S.Literal("add_bot") }),
	S.Struct({ type: S.Literal("remove_bot"), playerId: UserIdSchema }),
	S.Struct({ type: S.Literal("start_game") }),
	S.Struct({ type: S.Literal("setup_build_settlement"), intersectionId: S.Int }),
	S.Struct({ type: S.Literal("setup_build_road"), edgeId: S.Int }),
	S.Struct({ type: S.Literal("roll_dice") }),
	S.Struct({ type: S.Literal("end_turn") }),
	S.Struct({ type: S.Literal("build_road"), edgeId: S.Int }),
	S.Struct({ type: S.Literal("build_settlement"), intersectionId: S.Int }),
	S.Struct({ type: S.Literal("build_city"), intersectionId: S.Int }),
	S.Struct({ type: S.Literal("buy_dev_card") }),
	S.Struct({ type: S.Literal("activate_knight"), cardId: S.String }),
	S.Struct({
		type: S.Literal("play_road_building"),
		cardId: S.String,
		edgeId: S.Int,
	}),
	S.Struct({ type: S.Literal("place_road_building"), edgeId: S.Int }),
	S.Struct({
		type: S.Literal("play_year_of_plenty"),
		cardId: S.String,
		resources: S.Tuple([ResourceSchema, ResourceSchema]),
	}),
	S.Struct({
		type: S.Literal("play_monopoly"),
		cardId: S.String,
		resource: ResourceSchema,
	}),
	S.Struct({
		type: S.Literal("move_robber"),
		hexId: S.Int,
		stealFrom: S.optionalKey(UserIdSchema),
	}),
	S.Struct({ type: S.Literal("discard"), cards: PartialResourceHandSchema }),
	S.Struct({
		type: S.Literal("bank_trade"),
		give: PartialResourceHandSchema,
		receive: PartialResourceHandSchema,
	}),
	S.Struct({
		type: S.Literal("offer_trade"),
		offer: PartialResourceHandSchema,
		request: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
		targetId: S.optionalKey(UserIdSchema),
	}),
	S.Struct({
		type: S.Literal("counter_trade"),
		parentOfferId: S.String,
		offer: PartialResourceHandSchema,
		request: PartialResourceHandSchema,
		offerAny: S.optionalKey(S.Boolean),
		requestAny: S.optionalKey(S.Boolean),
	}),
	S.Struct({
		type: S.Literal("accept_trade"),
		offerId: S.String,
		give: S.optionalKey(PartialResourceHandSchema),
	}),
	S.Struct({
		type: S.Literal("confirm_trade"),
		offerId: S.String,
		withPlayerId: UserIdSchema,
		take: S.optionalKey(PartialResourceHandSchema),
	}),
	S.Struct({ type: S.Literal("reject_trade"), offerId: S.String }),
	S.Struct({ type: S.Literal("cancel_trade"), offerId: S.String }),
	S.Struct({ type: S.Literal("heartbeat") }),
	S.Struct({ type: S.Literal("reconnect"), token: S.String }),
])

/** Parsed {@link GameActionSchema}. */
export type GameAction = typeof GameActionSchema.Type

/** Builds a version-1 {@link MessageEnvelope} for outbound WebSocket frames. */
export function createEnvelope(
	type: MessageEnvelope["type"],
	name: string,
	payload: unknown,
	requestId?: RequestId,
): MessageEnvelope {
	return {
		v: 1,
		type,
		name,
		payload,
		requestId,
	}
}

/** Validates a raw JSON string into a valid JSON object. */
export const decodeJSON = S.decodeUnknownExit(S.UnknownFromJsonString)

/** Validates a client action name and payload against {@link GameActionSchema}. */
export const decodeGameAction = S.decodeUnknownExit(GameActionSchema)

/** Parses and validates a raw WebSocket text frame */
export const decodeMessage = S.decodeUnknownExit(MessagePayloadSchema)

/** Validates room settings. */
export const decodeRoomSettings = S.decodeUnknownExit(RoomSettingsSchema)

/** Parses a raw WebSocket text frame into a validated envelope. */
export function parseMessage(text: string): MessageEnvelope | null {
	const exit = decodeJSON(text).pipe(decodeMessage)
	if (Exit.isFailure(exit)) return null
	return exit.value
}

/** Validates a client action name and payload for the current game phase. */
export function parseGameAction(
	name: string,
	payload: unknown,
	phase: (typeof GamePhaseSchema)["Type"],
): Effect.Effect<GameAction, InvalidActionError> {
	return Effect.gen(function* () {
		const body =
			typeof payload === "object" && payload !== null ? { type: name, ...payload } : { type: name }
		const exit = decodeGameAction(body)
		if (Exit.isSuccess(exit)) return exit.value
		return yield* new InvalidActionError({
			action: name,
			phase,
			reason: "Invalid payload",
		})
	})
}
