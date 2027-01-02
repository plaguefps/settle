import { Schema } from "effect"

export const HexId = Schema.String.pipe(Schema.brand("HexId"))

export type HexId = typeof HexId.Type

export const VertexId = Schema.String.pipe(Schema.brand("VertexId"))

export type VertexId = typeof VertexId.Type

export const EdgeId = Schema.String.pipe(Schema.brand("EdgeId"))

export type EdgeId = typeof EdgeId.Type

export const Axial = Schema.Struct({ q: Schema.Int, r: Schema.Int })

export type Axial = typeof Axial.Type

export const LatticePoint = Schema.Struct({ x: Schema.Int, y: Schema.Int })

export type LatticePoint = typeof LatticePoint.Type

export const ProductiveTerrain = Schema.Literals([
	"forest",
	"pasture",
	"fields",
	"hills",
	"mountains",
])

export type ProductiveTerrain = typeof ProductiveTerrain.Type

export const RollNumber = Schema.Literals([2, 3, 4, 5, 6, 8, 9, 10, 11, 12])

export type RollNumber = typeof RollNumber.Type

export const HexFace = Schema.Union([
	Schema.Struct({ terrain: Schema.Literal("desert") }),
	Schema.Struct({ terrain: ProductiveTerrain, number: RollNumber }),
])

export type HexFace = typeof HexFace.Type

export const HexTopology = Schema.Struct({
	id: HexId,
	axial: Axial,
	vertices: Schema.Array(VertexId).check(Schema.isBetweenLength(6, 6)),
	edges: Schema.Array(EdgeId).check(Schema.isBetweenLength(6, 6)),
	neighbors: Schema.Array(HexId),
})

export type HexTopology = typeof HexTopology.Type

export const Hex = Schema.Struct({ ...HexTopology.fields, face: HexFace })

export type Hex = typeof Hex.Type

export const Vertex = Schema.Struct({
	id: VertexId,
	point: LatticePoint,
	edges: Schema.Array(EdgeId),
	hexes: Schema.Array(HexId),
})

export type Vertex = typeof Vertex.Type

export const Edge = Schema.Struct({
	id: EdgeId,
	vertices: Schema.Tuple([VertexId, VertexId]),
	adjacentHexes: Schema.Union([Schema.Tuple([HexId]), Schema.Tuple([HexId, HexId])]),
})

export type Edge = typeof Edge.Type

export const Seed = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xffffffff }))

export type Seed = typeof Seed.Type

export const Rotation = Schema.Literals([0, 1, 2, 3, 4, 5])

export type Rotation = typeof Rotation.Type

/** In the order every list of resources shows them. */
export const Resource = Schema.Literals(["lumber", "brick", "wool", "grain", "ore"])

export type Resource = typeof Resource.Type

export const FrameId = Schema.Literals([1, 2, 3, 4, 5, 6]).pipe(Schema.brand("FrameId"))

export type FrameId = typeof FrameId.Type

export const PortId = Schema.String.pipe(Schema.brand("PortId"))

export type PortId = typeof PortId.Type

export const PortTrade = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("generic"), ratio: Schema.Literal(3) }),
	Schema.Struct({ kind: Schema.Literal("resource"), resource: Resource, ratio: Schema.Literal(2) }),
])

export type PortTrade = typeof PortTrade.Type

export const Port = Schema.Struct({ id: PortId, frame: FrameId, edge: EdgeId, trade: PortTrade })

export type Port = typeof Port.Type

export const SeaFrame = Schema.Struct({
	id: FrameId,
	coast: Schema.Array(EdgeId).check(Schema.isBetweenLength(5, 5)),
	ports: Schema.Array(PortId),
})

export type SeaFrame = typeof SeaFrame.Type

export const Board = Schema.Struct({
	version: Schema.Literal("base-2025-v2"),
	seed: Seed,
	rotation: Rotation,
	hexes: Schema.Array(Hex).check(Schema.isBetweenLength(19, 19)),
	vertices: Schema.Array(Vertex).check(Schema.isBetweenLength(54, 54)),
	edges: Schema.Array(Edge).check(Schema.isBetweenLength(72, 72)),
	coast: Schema.Array(EdgeId).check(Schema.isBetweenLength(30, 30)),
	frames: Schema.Array(SeaFrame).check(Schema.isBetweenLength(6, 6)),
	ports: Schema.Array(Port).check(Schema.isBetweenLength(9, 9)),
	robber: HexId,
})

export type Board = typeof Board.Type
