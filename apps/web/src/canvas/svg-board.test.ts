import { Board, createBaseBoard, HexId } from "@settle/game-model"
import { Array, Effect, Option, Order, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, expect as assert, it } from "vite-plus/test"
import { projectLattice } from "./board-geometry"
import { Pieces } from "./board-renderer"
import { svgBoard } from "./svg-board"

const HarnessMessage = UiSchema.TaggedEnum({})

const HarnessModel = Schema.Struct({
	board: Board,
	pieces: Pieces,
	placed: Schema.Array(Schema.String),
	rolled: Schema.Option(Schema.Int),
	ariaLabel: Schema.String,
})

const BoardHarness = Html.component({
	name: "SvgBoardHarness",
	model: HarnessModel,
	message: HarnessMessage,
	props: Schema.Struct({
		board: Board,
		pieces: Pieces,
		placed: Schema.Array(Schema.String),
		rolled: Schema.Option(Schema.Int),
		ariaLabel: Schema.String,
	}),
}).make({
	init: $ => ({
		board: $.props.board,
		pieces: $.props.pieces,
		placed: $.props.placed,
		rolled: $.props.rolled,
		ariaLabel: $.props.ariaLabel,
	}),
	update: $ => $.model,
	view: (h, model) =>
		svgBoard({
			board: model.board,
			pieces: model.pieces,
			placed: model.placed,
			rolled: model.rolled,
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
	readonly placed: ReadonlyArray<string>
	readonly rolled: Option.Option<number>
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

		withBoard({ board, pieces, placed: [], rolled: Option.none(), ariaLabel }, s => {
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
			assert(robberNode.attrs?.["data-hex-id"]).toBe(robberHex.id)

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

	it("raises a building put up while the tab watched, and leaves the others standing", () => {
		const road = Array.getUnsafe(board.edges, 0)
		const other = Array.getUnsafe(board.edges, 1)
		const corner = Array.getUnsafe(board.vertices, 0)

		const pieces = emptyPieces({
			roads: [
				{ edge: road.id, seat: "A" },
				{ edge: other.id, seat: "B" },
			],
			buildings: [{ vertex: corner.id, seat: "A", kind: "city" }],
		})

		const dropping = (placed: ReadonlyArray<string>, count: number) =>
			withBoard({ board, pieces, placed, rolled: Option.none(), ariaLabel: "Board." }, s => {
				s.expect(slot("board-road"))
					.toHaveCount(2)
					.expect(slot("board-building"))
					.toHaveCount(1)
					.expect(slot("board-dust"))
					.toHaveCount(count)
			})

		dropping([], 0)
		dropping([road.id], 0)
		dropping([road.id, `${corner.id}:city`], 1)
		// The settlement that stood there before the city came down is not the city.
		dropping([`${corner.id}:settlement`], 0)
	})

	it("omits the robber when pieces.robber is not on the board", () => {
		const missingHex = Schema.decodeSync(HexId)("h:99:99")

		const pieces = emptyPieces({ robber: missingHex })

		withBoard({ board, pieces, placed: [], rolled: Option.none(), ariaLabel: "Board." }, s => {
			s.expect(slot("board-robber"))
				.toHaveCount(0)
				.expect(HtmlLocator.role("img", { name: "Board." }))
				.toExist()
		})
	})

	it("gives every port two docks of one length", () => {
		withBoard(
			{ board, pieces: emptyPieces(), placed: [], rolled: Option.none(), ariaLabel: "Board." },
			s => {
				const ports = s.all(slot("board-port"))

				assert(ports).toHaveLength(9)

				for (const port of ports) {
					const reaches = Array.map(
						Array.filter(
							Locator.elements(port),
							({ attrs }) => attrs?.["data-slot"] === "board-dock",
						),
						({ attrs }) => Number(attrs?.["data-length"]),
					)

					assert(reaches).toHaveLength(2)
					assert(Array.getUnsafe(reaches, 0)).toBeGreaterThan(0)
					// The drawing rounds its coordinates.
					assert(Array.getUnsafe(reaches, 0)).toBeCloseTo(Array.getUnsafe(reaches, 1), 0)
				}
			},
		)
	})

	it("lights the tiles that pay a roll, and not the one the robber blocks", () => {
		// Every number but 2 and 12 is on two tiles.
		const number = 8

		const paying = Array.filter(
			board.hexes,
			({ face }) => "number" in face && face.number === number,
		)

		const rolled = Option.some(number)
		const lit = Locator.and(slot("board-glow"), Locator.attr("data-lit", "true"))

		withBoard({ board, pieces: emptyPieces(), placed: [], rolled, ariaLabel: "Board." }, s => {
			s.expect(lit).toHaveCount(paying.length)
		})

		withBoard(
			{
				board,
				pieces: emptyPieces({ robber: Array.getUnsafe(paying, 0).id }),
				placed: [],
				rolled,
				ariaLabel: "Board.",
			},
			s => {
				s.expect(lit).toHaveCount(paying.length - 1)
			},
		)
	})
})
