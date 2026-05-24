import { Result } from "better-result"
import { z } from "zod"
import { InvalidActionError } from "@/errors/game"
import {
	BOARD_MODES,
	BUILDING_KINDS,
	DEV_CARD_TYPES,
	GAME_PHASES,
	PIECES,
	RESOURCES,
	TERRAINS,
} from "../types"

export const messageEnvelopeSchema = z.object({
	v: z.literal(1),
	type: z.enum(["action", "event", "error"]),
	name: z.string(),
	payload: z.unknown(),
	requestId: z.string().optional(),
})

export type MessageEnvelope = z.infer<typeof messageEnvelopeSchema>

export const roomSettingsSchema = z.object({
	boardMode: z.enum(BOARD_MODES).default("standard_spiral"),
	victoryPoints: z.number().int().min(8).max(14).default(10),
	turnTimerSeconds: z.number().int().min(0).max(300).default(0),
})

export type RoomSettings = z.infer<typeof roomSettingsSchema>

export const lobbyPlayerSchema = z.object({
	userId: z.string(),
	displayName: z.string(),
	isHost: z.boolean(),
	ready: z.boolean(),
	color: z.string(),
})

export const publicRoomSchema = z.object({
	roomId: z.string(),
	name: z.string(),
	hostName: z.string(),
	playerCount: z.number(),
	maxPlayers: z.number(),
	settings: roomSettingsSchema,
})

export type PublicRoom = z.infer<typeof publicRoomSchema>

/** POST /init on GameRoomDO */
export const initRoomBodySchema = z.object({
	roomId: z.string(),
	name: z.string(),
	hostId: z.string(),
	hostName: z.string(),
})

export type InitRoomBody = z.infer<typeof initRoomBodySchema>

/** POST /join on GameRoomDO */
export const joinRoomBodySchema = z.object({
	userId: z.string(),
	displayName: z.string(),
})

export type JoinRoomBody = z.infer<typeof joinRoomBodySchema>

/** POST /api/rooms */
export const createRoomApiBodySchema = z.object({
	name: z.string().trim().min(1, "Room name is required"),
})

export type CreateRoomApiBody = z.infer<typeof createRoomApiBodySchema>

/** POST /register on LobbyRegistryDO */
export const registerRoomBodySchema = z.object({
	roomId: z.string(),
	name: z.string(),
	hostName: z.string(),
	playerCount: z.number().int().min(0),
	maxPlayers: z.number().int().min(1),
	settings: roomSettingsSchema,
})

export type RegisterRoomBody = z.infer<typeof registerRoomBodySchema>

/** POST /unregister on LobbyRegistryDO */
export const unregisterRoomBodySchema = z.object({
	roomId: z.string(),
})

export type UnregisterRoomBody = z.infer<typeof unregisterRoomBodySchema>

/** Room the user can return to after leaving the game WebSocket. */
export const pendingReconnectRoomSchema = z.object({
	roomId: z.string(),
	roomName: z.string(),
})

export type PendingReconnectRoom = z.infer<typeof pendingReconnectRoomSchema>

export const roomInviteNotifyPayloadSchema = z.object({
	fromUserId: z.string(),
	roomId: z.string(),
	roomName: z.string(),
})

/** POST /notify on UserSessionDO */
export const notifyBodySchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("room_invite"),
		payload: roomInviteNotifyPayloadSchema,
	}),
	z.object({
		type: z.literal("room_disconnected"),
		payload: pendingReconnectRoomSchema,
	}),
	z.object({
		type: z.literal("room_reconnected"),
		payload: z.object({ roomId: z.string() }),
	}),
	z.object({
		type: z.literal("room_kicked"),
		payload: z.object({ roomId: z.string() }),
	}),
])

export type NotifyBody = z.infer<typeof notifyBodySchema>

export const boardSnapshotSchema = z.object({
	hexes: z.array(
		z.object({
			terrain: z.enum(TERRAINS),
			number: z.number().nullable(),
		}),
	),
	ports: z.array(
		z.object({
			type: z.enum(["generic_3", "special_2"]),
			resource: z.enum(RESOURCES).nullable(),
			intersectionIds: z.tuple([z.number(), z.number()]),
		}),
	),
	robberHexId: z.number(),
})

export type BoardSnapshot = z.infer<typeof boardSnapshotSchema>

export const buildingSchema = z.object({
	playerId: z.string(),
	kind: z.enum(BUILDING_KINDS),
})

export const gameActionSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("toggle_ready") }),
	z.object({ type: z.literal("set_visibility"), public: z.boolean() }),
	z.object({ type: z.literal("update_settings"), settings: roomSettingsSchema.partial() }),
	z.object({ type: z.literal("invite_friend"), friendId: z.string() }),
	z.object({ type: z.literal("kick_player"), playerId: z.string() }),
	z.object({ type: z.literal("start_game") }),
	z.object({ type: z.literal("setup_place_settlement"), intersectionId: z.number() }),
	z.object({ type: z.literal("setup_place_road"), edgeId: z.number() }),
	z.object({ type: z.literal("roll_dice") }),
	z.object({ type: z.literal("end_turn") }),
	z.object({ type: z.literal("build_road"), edgeId: z.number() }),
	z.object({ type: z.literal("build_settlement"), intersectionId: z.number() }),
	z.object({ type: z.literal("build_city"), intersectionId: z.number() }),
	z.object({ type: z.literal("buy_dev_card") }),
	z.object({ type: z.literal("activate_knight"), cardId: z.string() }),
	z.object({
		type: z.literal("play_road_building"),
		cardId: z.string(),
		edgeId: z.number(),
	}),
	z.object({
		type: z.literal("play_year_of_plenty"),
		cardId: z.string(),
		resources: z.tuple([z.enum(RESOURCES), z.enum(RESOURCES)]),
	}),
	z.object({
		type: z.literal("play_monopoly"),
		cardId: z.string(),
		resource: z.enum(RESOURCES),
	}),
	z.object({ type: z.literal("move_robber"), hexId: z.number(), stealFrom: z.string().optional() }),
	z.object({ type: z.literal("discard"), cards: z.record(z.enum(RESOURCES), z.number()) }),
	z.object({
		type: z.literal("bank_trade"),
		give: z.record(z.enum(RESOURCES), z.number()),
		receive: z.record(z.enum(RESOURCES), z.number()),
	}),
	z.object({
		type: z.literal("offer_trade"),
		offer: z.record(z.enum(RESOURCES), z.number()),
		request: z.record(z.enum(RESOURCES), z.number()),
		offerAny: z.boolean().optional(),
		requestAny: z.boolean().optional(),
		targetId: z.string().optional(),
	}),
	z.object({
		type: z.literal("counter_trade"),
		parentOfferId: z.string(),
		offer: z.record(z.enum(RESOURCES), z.number()),
		request: z.record(z.enum(RESOURCES), z.number()),
		offerAny: z.boolean().optional(),
		requestAny: z.boolean().optional(),
	}),
	z.object({
		type: z.literal("accept_trade"),
		offerId: z.string(),
		give: z.record(z.enum(RESOURCES), z.number()).optional(),
	}),
	z.object({ type: z.literal("reject_trade"), offerId: z.string() }),
	z.object({ type: z.literal("cancel_trade"), offerId: z.string() }),
	z.object({ type: z.literal("heartbeat") }),
	z.object({ type: z.literal("reconnect"), token: z.string() }),
])

export type GameAction = z.infer<typeof gameActionSchema>

export const productionStockSchema = z.object({
	roads: z.number(),
	settlements: z.number(),
	cities: z.number(),
})

export const playerPrivateStateSchema = z.object({
	hand: z.record(z.enum(RESOURCES), z.number()),
	devCards: z.array(
		z.object({ id: z.string(), type: z.enum(DEV_CARD_TYPES), playable: z.boolean() }),
	),
	productionStock: productionStockSchema,
})

export type PlayerPrivateState = z.infer<typeof playerPrivateStateSchema>

export const playerPublicStateSchema = z.object({
	userId: z.string(),
	displayName: z.string(),
	color: z.string(),
	resourceCount: z.number(),
	devCardCount: z.number(),
	victoryPoints: z.number(),
	/** True total including hidden VP dev cards; only sent to that player's client. */
	trueVictoryPoints: z.number().optional(),
	knightsPlayed: z.number(),
	longestRoad: z.number(),
})

export const gameLogEntrySchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("turn_separator") }),
	z.object({
		kind: z.literal("placed"),
		userId: z.string(),
		piece: z.enum(PIECES),
	}),
	z.object({
		kind: z.literal("built"),
		userId: z.string(),
		piece: z.enum(PIECES),
	}),
	z.object({
		kind: z.literal("rolled"),
		userId: z.string(),
		dice: z.tuple([z.number(), z.number()]),
	}),
	z.object({
		kind: z.literal("got_resources"),
		userId: z.string(),
		resources: z.record(z.enum(RESOURCES), z.number()),
	}),
	z.object({ kind: z.literal("insufficient_stock") }),
	z.object({
		kind: z.literal("robber_blocked_production"),
		hexId: z.number(),
	}),
	z.object({
		kind: z.literal("discarded"),
		userId: z.string(),
		resources: z.record(z.enum(RESOURCES), z.number()),
	}),
	z.object({
		kind: z.literal("moved_robber"),
		userId: z.string(),
		hexId: z.number(),
		stealFrom: z.string().optional(),
	}),
	z.object({
		kind: z.literal("stole"),
		thiefId: z.string(),
		victimId: z.string(),
		resource: z.enum(RESOURCES).optional(),
	}),
	z.object({
		kind: z.literal("bought_dev_card"),
		userId: z.string(),
	}),
	z.object({
		kind: z.literal("activated_dev_card"),
		userId: z.string(),
		cardType: z.enum(DEV_CARD_TYPES),
	}),
	z.object({
		kind: z.literal("dev_card_stole"),
		userId: z.string(),
		resource: z.enum(RESOURCES),
		amount: z.number(),
	}),
	z.object({
		kind: z.literal("dev_card_took"),
		userId: z.string(),
		resources: z.record(z.enum(RESOURCES), z.number()),
	}),
	z.object({
		kind: z.literal("bank_traded"),
		userId: z.string(),
		gave: z.record(z.enum(RESOURCES), z.number()),
		took: z.record(z.enum(RESOURCES), z.number()),
	}),
	z.object({
		kind: z.literal("offered_trade"),
		userId: z.string(),
		offer: z.record(z.enum(RESOURCES), z.number()),
		request: z.record(z.enum(RESOURCES), z.number()),
		offerAny: z.boolean().optional(),
		requestAny: z.boolean().optional(),
	}),
	z.object({
		kind: z.literal("accepted_trade"),
		fromUserId: z.string(),
		toUserId: z.string(),
		gave: z.record(z.enum(RESOURCES), z.number()),
		took: z.record(z.enum(RESOURCES), z.number()),
		offerAny: z.boolean().optional(),
		requestAny: z.boolean().optional(),
	}),
	z.object({
		kind: z.literal("player_disconnected"),
		userId: z.string(),
	}),
	z.object({
		kind: z.literal("player_reconnected"),
		userId: z.string(),
	}),
])

export type GameLogEntry = z.infer<typeof gameLogEntrySchema>

export const gamePublicStateSchema = z.object({
	phase: z.enum(GAME_PHASES),
	roomId: z.string(),
	name: z.string(),
	hostId: z.string(),
	isPublic: z.boolean(),
	settings: roomSettingsSchema,
	players: z.array(lobbyPlayerSchema),
	board: boardSnapshotSchema.nullable(),
	roads: z.array(z.object({ edgeId: z.number(), playerId: z.string() })),
	buildings: z.array(
		z.object({ intersectionId: z.number(), playerId: z.string(), kind: z.enum(BUILDING_KINDS) }),
	),
	currentPlayerId: z.string().nullable(),
	setupRound: z.number().nullable(),
	setupStep: z.number().nullable(),
	setupTurnOrder: z.array(z.number()).optional(),
	setupPendingIntersection: z.number().nullable(),
	lastDice: z.tuple([z.number(), z.number()]).nullable(),
	longestRoadPlayerId: z.string().nullable(),
	largestArmyPlayerId: z.string().nullable(),
	winnerId: z.string().nullable(),
	pendingDiscard: z.array(z.string()),
	pendingRobberMove: z.boolean(),
	roadBuildingPending: z
		.object({
			userId: z.string(),
			placementsRemaining: z.number(),
		})
		.nullable()
		.optional(),
	devCardPlayedThisTurn: z.boolean().default(false),
	bankStock: z.record(z.enum(RESOURCES), z.number()),
	activeTradeOffers: z.array(
		z.object({
			id: z.string(),
			fromId: z.string(),
			toId: z.string().nullable(),
			offer: z.record(z.enum(RESOURCES), z.number()),
			request: z.record(z.enum(RESOURCES), z.number()),
			offerAny: z.boolean(),
			requestAny: z.boolean(),
			createdAt: z.number(),
			expiresAt: z.number(),
			declinedBy: z.array(z.string()),
			parentOfferId: z.string().optional(),
		}),
	),
	playerStates: z.array(playerPublicStateSchema),
	devCardsRemaining: z.number(),
	actionLog: z.array(gameLogEntrySchema).default([]),
	disconnectedUserIds: z.array(z.string()).default([]),
	turnDeadlineMs: z.number().nullable().optional(),
})

export type GamePublicState = z.infer<typeof gamePublicStateSchema>

export function createEnvelope(
	type: MessageEnvelope["type"],
	name: string,
	payload: unknown,
	requestId?: string,
): MessageEnvelope {
	return { v: 1, type, name, payload, requestId }
}

export function parseGameAction(
	name: string,
	payload: unknown,
	phase: string,
): Result<GameAction, InvalidActionError> {
	return Result.try({
		try: () =>
			gameActionSchema.parse({
				type: name,
				...(typeof payload === "object" && payload !== null ? payload : {}),
			}),
		catch: () =>
			new InvalidActionError({
				action: name,
				reason: "Invalid payload",
				phase,
			}),
	})
}

export function parseMessage(data: string): MessageEnvelope | null {
	const parsed = Result.try(() => JSON.parse(data))
	if (Result.isError(parsed)) return null
	const result = messageEnvelopeSchema.safeParse(parsed.value)
	return result.success ? result.data : null
}
