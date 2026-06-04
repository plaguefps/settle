import * as S from "effect/Schema"

export const ResourceSchema = S.Literals(["lumber", "brick", "wool", "grain", "ore"])
/** A single resource card type. */
export type Resource = typeof ResourceSchema.Type
/** Resource card types produced by terrain hexes. */
export const RESOURCES: Resource[] = ["lumber", "brick", "wool", "grain", "ore"]

export const TerrainSchema = S.Literals([
	"forest",
	"hills",
	"pasture",
	"fields",
	"mountains",
	"desert",
])
/** A board terrain label. */
export type Terrain = typeof TerrainSchema.Type
/** Terrain types on the island board. */
export const TERRAINS: Terrain[] = ["forest", "hills", "pasture", "fields", "mountains", "desert"]

export const TerrainCountSchema = S.Record(TerrainSchema, S.Int)
/** Standard Catan island terrain counts (19 hexes). */
export const STANDARD_TERRAIN_COUNTS: Readonly<Record<Terrain, number>> = {
	forest: 4,
	hills: 3,
	pasture: 4,
	fields: 4,
	mountains: 3,
	desert: 1,
}

/** Maps each producible terrain to its resource (desert has none). */
export const TERRAIN_TO_RESOURCE: Readonly<Record<Exclude<Terrain, "desert">, Resource>> = {
	forest: "lumber",
	hills: "brick",
	pasture: "wool",
	fields: "grain",
	mountains: "ore",
}

export const DevCardSchema = S.Literals([
	"knight",
	"road_building",
	"year_of_plenty",
	"monopoly",
	"victory_point",
])
/** A development card type. */
export type DevCardType = typeof DevCardSchema.Type

/** Development card kinds in the base-game deck. */
export const DEV_CARD_TYPES: ReadonlyArray<DevCardType> = [
	"knight",
	"road_building",
	"year_of_plenty",
	"monopoly",
	"victory_point",
]

export const GamePhaseSchema = S.Literals(["lobby", "setup", "playing", "finished"])
/** Current phase of the match. */
export type GamePhase = typeof GamePhaseSchema.Type
/** Lifecycle phases of a room or match. */
export const GAME_PHASES: ReadonlyArray<GamePhase> = ["lobby", "setup", "playing", "finished"]

export const SetupRoundSchema = S.Literals([1, 2])
/** Setup draft round number. */
export type SetupRound = typeof SetupRoundSchema.Type
/** Setup draft round: 1 = forward order, 2 = reverse. */
export const SETUP_ROUNDS: ReadonlyArray<SetupRound> = [1, 2]

export const PortTypeSchema = S.Literals(["generic_3", "special_2"])
/** Harbor trade ratio kind. */
export type PortType = typeof PortTypeSchema.Type
/** Harbor trade ratios (3:1 generic or 2:1 on one resource). */
export const PORT_TYPES: ReadonlyArray<PortType> = ["generic_3", "special_2"]

/** Count of each resource in a hand or bank stock. */
export type ResourceHand = Record<Resource, number>

/** Returns a hand with zero of every resource. */
export function emptyHand(): ResourceHand {
	return { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 }
}

/** Normalizes a partial hand from private state into a full {@link ResourceHand}. */
export function toResourceHand(partial: Partial<ResourceHand> | null | undefined): ResourceHand {
	return addResources(emptyHand(), partial ?? {})
}

/** Returns a new hand with `delta` added per resource (missing keys count as 0). */
export function addResources(hand: ResourceHand, delta: Partial<ResourceHand>): ResourceHand {
	const next = { ...hand }
	for (const r of RESOURCES) {
		next[r] += delta[r] ?? 0
	}
	return next
}

/** True when `hand` contains at least every amount in `cost`. */
export function hasResources(hand: ResourceHand, cost: Partial<ResourceHand>): boolean {
	return RESOURCES.every(r => hand[r] >= (cost[r] ?? 0))
}

/** Returns a new hand with `cost` subtracted per resource. */
export function subtractResources(hand: ResourceHand, cost: Partial<ResourceHand>): ResourceHand {
	const next = { ...hand }
	for (const r of RESOURCES) {
		next[r] -= cost[r] ?? 0
	}
	return next
}

/** Add cards to the bank supply (e.g. builds, discards). */
export function creditBank(stock: ResourceHand, delta: Partial<ResourceHand>): ResourceHand {
	return addResources(stock, delta)
}

/** Remove cards from the bank supply; counts floor at 0. */
export function debitBank(stock: ResourceHand, delta: Partial<ResourceHand>): ResourceHand {
	const next = { ...stock }
	for (const r of RESOURCES) {
		next[r] = Math.max(0, next[r] - (delta[r] ?? 0))
	}
	return next
}

export const PieceSchema = S.Literals(["road", "settlement", "city"])
/** A road, settlement, or city piece. */
export type Piece = typeof PieceSchema.Type
/** Placeable piece types (roads use edges; buildings use intersections). */
export const PIECES: ReadonlyArray<Piece> = ["road", "settlement", "city"]

export const BuildingKindSchema = S.Literals(["settlement", "city"])
/** Settlement or city on an intersection. */
export type BuildingKind = typeof BuildingKindSchema.Type
/** Pieces on intersections; roads are tracked on edges separately. */
export const BUILDING_KINDS: ReadonlyArray<BuildingKind> = ["settlement", "city"]

/** Resource costs for building and buying development cards. */
export const BUILD_COSTS = {
	road: { lumber: 1, brick: 1 } satisfies Partial<ResourceHand>,
	settlement: { lumber: 1, brick: 1, wool: 1, grain: 1 } satisfies Partial<ResourceHand>,
	city: { grain: 2, ore: 3 } satisfies Partial<ResourceHand>,
	devCard: { wool: 1, grain: 1, ore: 1 } satisfies Partial<ResourceHand>,
} as const

/** Shuffled development-card deck composition for a standard game. */
export const DEV_CARD_DECK: DevCardType[] = [
	...Array<DevCardType>(14).fill("knight"),
	...Array<DevCardType>(2).fill("road_building"),
	...Array<DevCardType>(2).fill("year_of_plenty"),
	...Array<DevCardType>(2).fill("monopoly"),
	...Array<DevCardType>(5).fill("victory_point"),
]

/** Maximum seats in a room. */
export const MAX_PLAYERS = 4
/** Minimum human or bot players required to start. */
export const MIN_PLAYERS = 2
/** Default victory-point target when settings omit a value. */
export const DEFAULT_VP_TO_WIN = 10
/** Allowed range for lobby victory-point target. */
export const MIN_VP_TO_WIN = 3
export const MAX_VP_TO_WIN = 14
/** Default per-turn action timer for lobby settings (seconds). */
export const DEFAULT_TURN_TIMER_SECONDS = 60
/** Allowed range for lobby turn timer (seconds). */
export const MIN_TURN_TIMER_SECONDS = 15
export const MAX_TURN_TIMER_SECONDS = 120

/** Per-player physical pieces available for building (Catan-style supply). */
export const PLAYER_PRODUCTION_LIMITS = {
	roads: 15,
	settlements: 5,
	cities: 4,
} as const

/** Key in {@link ProductionStock} for a piece type. */
export type ProductionPiece = keyof typeof PLAYER_PRODUCTION_LIMITS

/** Maps a {@link Piece} to its {@link ProductionStock} counter. */
export const PIECE_TO_PRODUCTION = {
	road: "roads",
	settlement: "settlements",
	city: "cities",
} as const satisfies Record<Piece, ProductionPiece>

/** Returns the production-stock field used by `piece`. */
export function pieceProductionKey(piece: Piece): ProductionPiece {
	return PIECE_TO_PRODUCTION[piece]
}

/** Remaining roads, settlements, and cities a player may still place. */
export type ProductionStock = Record<ProductionPiece, number>

/** Full starting supply for one player. */
export function initialProductionStock(): ProductionStock {
	return { ...PLAYER_PRODUCTION_LIMITS }
}

/** Development cards remaining in the bank for the match (deck size at start). */
export const DEV_CARDS_IN_BANK = DEV_CARD_DECK.length
/** Minimum continuous road length to claim longest road. */
export const LONGEST_ROAD_MIN = 5
/** Minimum knights played to claim largest army. */
export const LARGEST_ARMY_MIN = 3
