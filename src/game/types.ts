export const RESOURCES = ["lumber", "brick", "wool", "grain", "ore"] as const
export type Resource = (typeof RESOURCES)[number]

export const TERRAINS = ["forest", "hills", "pasture", "fields", "mountains", "desert"] as const
export type Terrain = (typeof TERRAINS)[number]

/** Standard Catan island terrain counts (19 hexes including one desert). */
export const STANDARD_TERRAIN_COUNTS: Record<Exclude<Terrain, "desert">, number> = {
	forest: 4,
	hills: 3,
	pasture: 4,
	fields: 4,
	mountains: 3,
}

export const TERRAIN_TO_RESOURCE: Record<Exclude<Terrain, "desert">, Resource> = {
	forest: "lumber",
	hills: "brick",
	pasture: "wool",
	fields: "grain",
	mountains: "ore",
}

export const DEV_CARD_TYPES = [
	"knight",
	"road_building",
	"year_of_plenty",
	"monopoly",
	"victory_point",
] as const
export type DevCardType = (typeof DEV_CARD_TYPES)[number]

export const GAME_PHASES = ["lobby", "setup", "playing", "finished"] as const
export type GamePhase = (typeof GAME_PHASES)[number]

export const SETUP_ROUNDS = [1, 2] as const
export type SetupRound = (typeof SETUP_ROUNDS)[number]

export const BOARD_MODES = ["standard_spiral", "random"] as const
export type BoardMode = (typeof BOARD_MODES)[number]

export const PORT_TYPES = ["generic_3", "special_2"] as const
export type PortType = (typeof PORT_TYPES)[number]

export type ResourceHand = Record<Resource, number>

export function emptyHand(): ResourceHand {
	return { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 }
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

export const PIECES = ["road", "settlement", "city"] as const
export type Piece = (typeof PIECES)[number]

/** Pieces on intersections; roads are tracked on edges separately. */
export const BUILDING_KINDS = ["settlement", "city"] as const
export type BuildingKind = (typeof BUILDING_KINDS)[number]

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

/** Per-player physical pieces available for building (Catan-style supply). */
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

/** Development cards remaining in the bank for the match (deck size at start). */
export const DEV_CARDS_IN_BANK = DEV_CARD_DECK.length
export const LONGEST_ROAD_MIN = 5
export const LARGEST_ARMY_MIN = 3
