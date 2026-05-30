import { Result } from "better-result"
import { z } from "zod"
import { invalidActionError, type InvalidActionError } from "@/errors/game"
import { tradeOfferSchema, type TradeOffer } from "../rules/trade-offer"
import {
	BUILDING_KINDS,
	DEFAULT_TURN_TIMER_SECONDS,
	DEFAULT_VP_TO_WIN,
	DEV_CARD_TYPES,
	GAME_PHASES,
	MAX_TURN_TIMER_SECONDS,
	MAX_VP_TO_WIN,
	MIN_TURN_TIMER_SECONDS,
	MIN_VP_TO_WIN,
	PIECES,
	RESOURCES,
	TERRAINS,
} from "../types"

/** Wire format for every WebSocket frame (versioned envelope). */
export const messageEnvelopeSchema = z.object({
	v: z.literal(1),
	type: z.enum(["action", "event", "error"]),
	name: z.string(),
	payload: z.unknown(),
	requestId: z.string().optional(),
})

/** Parsed {@link messageEnvelopeSchema}. */
export type MessageEnvelope = z.infer<typeof messageEnvelopeSchema>

/** Host-configurable match options validated at room creation. */
export const roomSettingsSchema = z.object({
	victoryPoints: z.number().int().min(MIN_VP_TO_WIN).max(MAX_VP_TO_WIN).default(DEFAULT_VP_TO_WIN),
	turnTimerSeconds: z
		.number()
		.int()
		.min(MIN_TURN_TIMER_SECONDS)
		.max(MAX_TURN_TIMER_SECONDS)
		.default(DEFAULT_TURN_TIMER_SECONDS),
})

/** Inferred {@link roomSettingsSchema}. */
export type RoomSettings = z.infer<typeof roomSettingsSchema>

/** One seated player in lobby or in-game player list broadcasts. */
export const lobbyPlayerSchema = z.object({
	userId: z.string(),
	displayName: z.string(),
	isHost: z.boolean(),
	ready: z.boolean(),
	color: z.string(),
	isBot: z.boolean().optional(),
})

/** Row in the public room browser (no secrets). */
export const publicRoomSchema = z.object({
	roomId: z.string(),
	name: z.string(),
	hostName: z.string(),
	playerCount: z.number(),
	maxPlayers: z.number(),
	settings: roomSettingsSchema,
})

/** Inferred {@link publicRoomSchema}. */
export type PublicRoom = z.infer<typeof publicRoomSchema>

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
export type RegisterRoomBody = {
	roomId: string
	name: string
	hostName: string
	playerCount: number
	maxPlayers: number
	settings: RoomSettings
}

/** Payload sent to remove a room from the public list. */
export type UnregisterRoomBody = {
	roomId: string
}

/** Room the user can return to after leaving the game WebSocket. */
export const pendingReconnectRoomSchema = z.object({
	roomId: z.string(),
	roomName: z.string(),
})

/** Inferred {@link pendingReconnectRoomSchema}. */
export type PendingReconnectRoom = z.infer<typeof pendingReconnectRoomSchema>

/** User-session notification pushed over the user WebSocket. */
export type NotifyBody =
	| { type: "room_disconnected"; payload: PendingReconnectRoom }
	| { type: "room_reconnected"; payload: { roomId: string } }
	| { type: "room_kicked"; payload: { roomId: string } }

/** Static board layout broadcast to clients (terrain, ports, robber). */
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

/** Inferred {@link boardSnapshotSchema}. */
export type BoardSnapshot = z.infer<typeof boardSnapshotSchema>

/** Building ownership in log or partial payloads. */
export const buildingSchema = z.object({
	playerId: z.string(),
	kind: z.enum(BUILDING_KINDS),
})

/** All client-to-server game actions (discriminated on `type`). */
export const gameActionSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("toggle_ready") }),
	z.object({ type: z.literal("set_visibility"), public: z.boolean() }),
	z.object({ type: z.literal("update_settings"), settings: roomSettingsSchema.partial() }),
	z.object({ type: z.literal("kick_player"), playerId: z.string() }),
	z.object({ type: z.literal("add_bot") }),
	z.object({ type: z.literal("remove_bot"), playerId: z.string() }),
	z.object({ type: z.literal("start_game") }),
	z.object({ type: z.literal("setup_build_settlement"), intersectionId: z.number() }),
	z.object({ type: z.literal("setup_build_road"), edgeId: z.number() }),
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
	z.object({ type: z.literal("place_road_building"), edgeId: z.number() }),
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
	z.object({
		type: z.literal("confirm_trade"),
		offerId: z.string(),
		withPlayerId: z.string(),
		take: z.record(z.enum(RESOURCES), z.number()).optional(),
	}),
	z.object({ type: z.literal("reject_trade"), offerId: z.string() }),
	z.object({ type: z.literal("cancel_trade"), offerId: z.string() }),
	z.object({ type: z.literal("heartbeat") }),
	z.object({ type: z.literal("reconnect"), token: z.string() }),
])

/** Parsed {@link gameActionSchema}. */
export type GameAction = z.infer<typeof gameActionSchema>

/** Remaining roads, settlements, and cities in a player's supply. */
export const productionStockSchema = z.object({
	roads: z.number(),
	settlements: z.number(),
	cities: z.number(),
})

/** Per-viewer secrets sent only to that player's WebSocket. */
export const playerPrivateStateSchema = z.object({
	hand: z.record(z.enum(RESOURCES), z.number()),
	devCards: z.array(
		z.object({ id: z.string(), type: z.enum(DEV_CARD_TYPES), playable: z.boolean() }),
	),
	productionStock: productionStockSchema,
})

/** Inferred {@link playerPrivateStateSchema}. */
export type PlayerPrivateState = z.infer<typeof playerPrivateStateSchema>

/** Opponent-visible stats for one seat. */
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

/** Redactable action-log events streamed in {@link GamePublicState}. */
export const gameLogEntrySchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("turn_separator") }),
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
		source: z.enum(["dice", "setup", "year_of_plenty"]).optional(),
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
		source: z.enum(["robber", "monopoly"]),
		thiefId: z.string(),
		victimId: z.string().optional(),
		resource: z.enum(RESOURCES).optional(),
		amount: z.number().optional(),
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

/** Inferred {@link gameLogEntrySchema}. */
export type GameLogEntry = z.infer<typeof gameLogEntrySchema>

/** Full room snapshot broadcast to connected clients (secrets redacted). */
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
			buildsRemaining: z.number(),
		})
		.nullable()
		.optional(),
	devCardPlayedThisTurn: z.boolean().default(false),
	bankStock: z.record(z.enum(RESOURCES), z.number()),
	activeTradeOffers: z.array(tradeOfferSchema),
	playerStates: z.array(playerPublicStateSchema),
	devCardsRemaining: z.number(),
	actionLog: z.array(gameLogEntrySchema).default([]),
	disconnectedUserIds: z.array(z.string()).default([]),
	turnDeadlineMs: z.number().nullable().optional(),
})

type GamePublicStateInferred = z.infer<typeof gamePublicStateSchema>

/** Client-visible room snapshot; trade offers use the same {@link TradeOffer} as server state. */
export type GamePublicState = Omit<GamePublicStateInferred, "activeTradeOffers"> & {
	activeTradeOffers: TradeOffer[]
}

/** Builds a version-1 {@link MessageEnvelope} for outbound WebSocket frames. */
export function createEnvelope(
	type: MessageEnvelope["type"],
	name: string,
	payload: unknown,
	requestId?: string,
): MessageEnvelope {
	return { v: 1, type, name, payload, requestId }
}

/** Validates a client action name and payload against {@link gameActionSchema}. */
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
			invalidActionError({
				action: name,
				reason: "Invalid payload",
				phase,
			}),
	})
}

/** Parses and validates a raw WebSocket text frame; returns null on failure. */
export function parseMessage(data: string): MessageEnvelope | null {
	const parsed = Result.try(() => JSON.parse(data))
	if (Result.isError(parsed)) return null
	const result = messageEnvelopeSchema.safeParse(parsed.value)
	return result.success ? result.data : null
}
