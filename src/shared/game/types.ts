import * as S from "effect/Schema"

export const ResourceSchema = S.Literals(["lumber", "brick", "wool", "grain", "ore"])
export type Resource = typeof ResourceSchema.Type
export const RESOURCES: Resource[] = ["lumber", "brick", "wool", "grain", "ore"]

export const TerrainSchema = S.Literals([
	"forest",
	"hills",
	"pasture",
	"fields",
	"mountains",
	"desert",
])
export type Terrain = typeof TerrainSchema.Type
export const TERRAINS: Terrain[] = ["forest", "hills", "pasture", "fields", "mountains", "desert"]

export const TerrainCountSchema = S.Record(TerrainSchema, S.Int)
export const STANDARD_TERRAIN_COUNTS: Readonly<Record<Terrain, number>> = {
	forest: 4,
	hills: 3,
	pasture: 4,
	fields: 4,
	mountains: 3,
	desert: 1,
}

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
export type DevCardType = typeof DevCardSchema.Type

export const DEV_CARD_TYPES: ReadonlyArray<DevCardType> = [
	"knight",
	"road_building",
	"year_of_plenty",
	"monopoly",
	"victory_point",
]

export const GamePhaseSchema = S.Literals(["lobby", "setup", "playing", "finished"])
export type GamePhase = typeof GamePhaseSchema.Type
export const GAME_PHASES: ReadonlyArray<GamePhase> = ["lobby", "setup", "playing", "finished"]

export const SetupRoundSchema = S.Literals([1, 2])
export type SetupRound = typeof SetupRoundSchema.Type
export const SETUP_ROUNDS: ReadonlyArray<SetupRound> = [1, 2]

export const PortTypeSchema = S.Literals(["generic_3", "special_2"])
export type PortType = typeof PortTypeSchema.Type
export const PORT_TYPES: ReadonlyArray<PortType> = ["generic_3", "special_2"]

export type ResourceHand = Record<Resource, number>

export function emptyHand(): ResourceHand {
	return { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 }
}

export function toResourceHand(partial: Partial<ResourceHand> | null | undefined): ResourceHand {
	return addResources(emptyHand(), partial ?? {})
}

export function addResources(hand: ResourceHand, delta: Partial<ResourceHand>): ResourceHand {
	const next = { ...hand }
	for (const r of RESOURCES) {
		next[r] += delta[r] ?? 0
	}
	return next
}

export function hasResources(hand: ResourceHand, cost: Partial<ResourceHand>): boolean {
	return RESOURCES.every(r => hand[r] >= (cost[r] ?? 0))
}

export function subtractResources(hand: ResourceHand, cost: Partial<ResourceHand>): ResourceHand {
	const next = { ...hand }
	for (const r of RESOURCES) {
		next[r] -= cost[r] ?? 0
	}
	return next
}

export function creditBank(stock: ResourceHand, delta: Partial<ResourceHand>): ResourceHand {
	return addResources(stock, delta)
}

export function debitBank(stock: ResourceHand, delta: Partial<ResourceHand>): ResourceHand {
	const next = { ...stock }
	for (const r of RESOURCES) {
		next[r] = Math.max(0, next[r] - (delta[r] ?? 0))
	}
	return next
}

export const PieceSchema = S.Literals(["road", "settlement", "city"])
export type Piece = typeof PieceSchema.Type
export const PIECES: ReadonlyArray<Piece> = ["road", "settlement", "city"]

export const BuildingKindSchema = S.Literals(["settlement", "city"])
export type BuildingKind = typeof BuildingKindSchema.Type
export const BUILDING_KINDS: ReadonlyArray<BuildingKind> = ["settlement", "city"]

export const BUILD_COSTS = {
	road: { lumber: 1, brick: 1 } satisfies Partial<ResourceHand>,
	settlement: { lumber: 1, brick: 1, wool: 1, grain: 1 } satisfies Partial<ResourceHand>,
	city: { grain: 2, ore: 3 } satisfies Partial<ResourceHand>,
	devCard: { wool: 1, grain: 1, ore: 1 } satisfies Partial<ResourceHand>,
} as const

export const DEV_CARD_DECK: DevCardType[] = [
	...Array<DevCardType>(14).fill("knight"),
	...Array<DevCardType>(2).fill("road_building"),
	...Array<DevCardType>(2).fill("year_of_plenty"),
	...Array<DevCardType>(2).fill("monopoly"),
	...Array<DevCardType>(5).fill("victory_point"),
]

export const MAX_PLAYERS = 4
export const MIN_PLAYERS = 2
export const DEFAULT_VP_TO_WIN = 10
export const MIN_VP_TO_WIN = 3
export const MAX_VP_TO_WIN = 14
export const DEFAULT_TURN_TIMER_SECONDS = 60
export const MIN_TURN_TIMER_SECONDS = 15
export const MAX_TURN_TIMER_SECONDS = 120

export const PLAYER_PRODUCTION_LIMITS = {
	roads: 15,
	settlements: 5,
	cities: 4,
} as const

export type ProductionPiece = keyof typeof PLAYER_PRODUCTION_LIMITS

export const PIECE_TO_PRODUCTION = {
	road: "roads",
	settlement: "settlements",
	city: "cities",
} as const satisfies Record<Piece, ProductionPiece>

export function pieceProductionKey(piece: Piece): ProductionPiece {
	return PIECE_TO_PRODUCTION[piece]
}

export type ProductionStock = Record<ProductionPiece, number>

export function initialProductionStock(): ProductionStock {
	return { ...PLAYER_PRODUCTION_LIMITS }
}

export const DEV_CARDS_IN_BANK = DEV_CARD_DECK.length
export const LONGEST_ROAD_MIN = 5
export const LARGEST_ARMY_MIN = 3
