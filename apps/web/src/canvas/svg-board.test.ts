import { Board, createBaseBoard, HexId } from "@settle/game-model"
import { Array, Effect, Order, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, expect as assert, it } from "vite-plus/test"
import { hexCenter, projectLattice } from "./board-geometry"
import { Pieces } from "./board-renderer"
import { svgBoard } from "./svg-board"

const HarnessMessage = UiSchema.TaggedEnum({})

const HarnessModel = Schema.Struct({
	board: Board,
	pieces: Pieces,
	ariaLabel: Schema.String,
})

const BoardHarness = Html.component({
	name: "SvgBoardHarness",
	model: HarnessModel,
	message: HarnessMessage,
	props: Schema.Struct({
		board: Board,
		pieces: Pieces,
		ariaLabel: Schema.String,
	}),
}).make({
	init: $ => ({
		board: $.props.board,
		pieces: $.props.pieces,
		ariaLabel: $.props.ariaLabel,
	}),
	update: $ => $.model,
	view: (h, model) =>
		svgBoard({
			board: model.board,
			pieces: model.pieces,
			ariaLabel: model.ariaLabel,
			h,
		}),
})

const slot = (name: string) =>
	Locator.make(`[data-slot="${name}"]`, root =>
		Array.filter(Locator.elements(root), node => node.attrs?.["data-slot"] === name),
	)

type BoardHarnessProps = {
	readonly board: Board
	readonly pieces: Pieces
	readonly ariaLabel: string
}

const withBoard = (
	props: BoardHarnessProps,
	run: (scene: HtmlScene.Steps<typeof BoardHarness>) => void,
) =>
	Effect.gen(function* () {
		const scene = yield* HtmlScene.make(BoardHarness, props)

		run(scene)
	}).pipe(Effect.scoped, Effect.runSync)

const board = Effect.runSync(createBaseBoard({ seed: 2025 }))

const baseSeats: Pieces["seats"] = [
	{ id: "A", color: "red" },
	{ id: "B", color: "blue" },
	{ id: "C", color: "orange" },
]

const emptyPieces = (overrides: Partial<Pieces> = {}): Pieces => ({
	robber: board.robber,
	generation: 0,
	roads: [],
	buildings: [],
	seats: baseSeats,
	...overrides,
})

const vertexByY = Order.mapInput(
	Order.Number,
	(item: Board["vertices"][number]) => projectLattice(item.point).y,
)

describe("svgBoard", () => {
	it("renders 19 hexes, 18 number discs, 9 ports, robber, roads, and buildings sorted by y", () => {
		const roadEdge = Array.getUnsafe(board.edges, 0).id
		const verticesByY = Array.sort(board.vertices, vertexByY)
		const topVertex = Array.getUnsafe(verticesByY, 0).id
		const bottomVertex = Array.getUnsafe(verticesByY, verticesByY.length - 1).id
		const robberHex = Array.getUnsafe(board.hexes, 4)

		const pieces = emptyPieces({
			robber: robberHex.id,
			roads: [{ edge: roadEdge, seat: "A" }],
			buildings: [
				{ vertex: bottomVertex, seat: "B", kind: "city" },
				{ vertex: topVertex, seat: "A", kind: "settlement" },
			],
		})

		const ariaLabel = `Board. The robber is on ${robberHex.face.terrain}.`

		withBoard({ board, pieces, ariaLabel }, s => {
			s.expect(slot("board"))
				.toHaveCount(1)
				.expect(slot("board-hex"))
				.toHaveCount(19)
				.expect(slot("board-number"))
				.toHaveCount(18)
				.expect(slot("board-port"))
				.toHaveCount(9)
				.expect(slot("board-road"))
				.toHaveCount(1)
				.expect(slot("board-building"))
				.toHaveCount(2)
				.expect(slot("board-robber"))
				.toHaveCount(1)
				.expect(HtmlLocator.role("img", { name: ariaLabel }))
				.toExist()

			const robberNode = s.get(slot("board-robber"))
			const expectedPos = hexCenter(robberHex)
			assert(robberNode.attrs?.["data-hex-id"]).toBe(robberHex.id)
			assert(robberNode.attrs?.transform).toBe(`translate(${expectedPos.x} ${expectedPos.y})`)

			const renderedBuildings = s.all(slot("board-building"))
			assert(Array.map(renderedBuildings, node => node.attrs?.["data-vertex-id"])).toEqual([
				topVertex,
				bottomVertex,
			])
			assert(Array.map(renderedBuildings, node => node.attrs?.["data-kind"])).toEqual([
				"settlement",
				"city",
			])
		})
	})

	it("omits the robber when pieces.robber is not on the board", () => {
		const missingHex = Schema.decodeSync(HexId)("h:99:99")

		withBoard({ board, pieces: emptyPieces({ robber: missingHex }), ariaLabel: "Board." }, s => {
			s.expect(slot("board-robber"))
				.toHaveCount(0)
				.expect(HtmlLocator.role("img", { name: "Board." }))
				.toExist()
		})
	})
})
