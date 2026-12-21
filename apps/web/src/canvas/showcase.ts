import type { Pieces } from "./board-renderer"
import { SetupGeneration } from "@settle/game-engine"
import { createBaseBoard, EdgeId, HexId, VertexId } from "@settle/game-model"
import { Effect } from "effect"

/** The island on the front page, which is the same one on every visit. */
export const showcaseBoard = Effect.runSync(createBaseBoard({ seed: 5 }))

/** A game under way on it, so the page shows what the pieces are for. */
export const showcasePieces: Pieces = {
	generation: SetupGeneration.make(0),
	robber: HexId.make("h:-1:2"),
	seats: [
		{ id: "A", color: "red" },
		{ id: "B", color: "blue" },
		{ id: "C", color: "orange" },
		{ id: "D", color: "white" },
	],
	roads: [
		{ edge: EdgeId.make("e:v:2:2|v:3:1"), seat: "A" },
		{ edge: EdgeId.make("e:v:-2:-4|v:-1:-5"), seat: "A" },
		{ edge: EdgeId.make("e:v:-1:-5|v:0:-4"), seat: "A" },
		{ edge: EdgeId.make("e:v:-1:-7|v:-1:-5"), seat: "A" },
		{ edge: EdgeId.make("e:v:1:5|v:2:4"), seat: "B" },
		{ edge: EdgeId.make("e:v:1:-5|v:2:-4"), seat: "B" },
		{ edge: EdgeId.make("e:v:-3:-1|v:-3:1"), seat: "C" },
		{ edge: EdgeId.make("e:v:0:2|v:0:4"), seat: "C" },
		{ edge: EdgeId.make("e:v:0:4|v:1:5"), seat: "C" },
		{ edge: EdgeId.make("e:v:1:5|v:1:7"), seat: "C" },
		{ edge: EdgeId.make("e:v:0:8|v:1:7"), seat: "C" },
		{ edge: EdgeId.make("e:v:-1:7|v:0:8"), seat: "C" },
		{ edge: EdgeId.make("e:v:1:-1|v:1:1"), seat: "D" },
		{ edge: EdgeId.make("e:v:-1:1|v:0:2"), seat: "D" },
	],
	buildings: [
		{ vertex: VertexId.make("v:3:1"), seat: "A", kind: "city" },
		{ vertex: VertexId.make("v:-2:-4"), seat: "A", kind: "settlement" },
		{ vertex: VertexId.make("v:0:-4"), seat: "A", kind: "settlement" },
		{ vertex: VertexId.make("v:-1:-7"), seat: "A", kind: "settlement" },
		{ vertex: VertexId.make("v:2:4"), seat: "B", kind: "settlement" },
		{ vertex: VertexId.make("v:2:-4"), seat: "B", kind: "settlement" },
		{ vertex: VertexId.make("v:-3:-1"), seat: "C", kind: "settlement" },
		{ vertex: VertexId.make("v:0:4"), seat: "C", kind: "settlement" },
		{ vertex: VertexId.make("v:1:7"), seat: "C", kind: "settlement" },
		{ vertex: VertexId.make("v:-1:7"), seat: "C", kind: "settlement" },
		{ vertex: VertexId.make("v:1:-1"), seat: "D", kind: "city" },
		{ vertex: VertexId.make("v:-1:1"), seat: "D", kind: "city" },
	],
}
