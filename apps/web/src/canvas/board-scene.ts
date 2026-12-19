import type { BoardAttempt, Pieces } from "./board-renderer"
import type { TextStyleOptions } from "pixi.js"
import { Board, VertexId, EdgeId, HexId, PortId } from "@settle/game-model"
import { Array, MutableHashMap, Option, Schema } from "effect"
import { Container, Graphics, Sprite, Text, Texture } from "pixi.js"
import { hexCenter, projectLattice as project } from "./board-geometry"
import { makePieceScene, type PieceTextures } from "./piece-scene"

const hexesEqual = Schema.toEquivalence(Board.fields.hexes)

const verticesEqual = Schema.toEquivalence(Board.fields.vertices)

const edgesEqual = Schema.toEquivalence(Board.fields.edges)

const coastEqual = Schema.toEquivalence(Board.fields.coast)

const framesEqual = Schema.toEquivalence(Board.fields.frames)

const portsEqual = Schema.toEquivalence(Board.fields.ports.value)

const vertex = (board: Board, id: VertexId) =>
	// Generated edge endpoints reference board vertices; a missing vertex means corrupt topology.
	project(Option.getOrThrow(Array.findFirst(board.vertices, item => item.id === id)).point)

const edge = (board: Board, id: EdgeId) =>
	// Generated coast and port IDs reference board edges; missing edges mean corrupt topology.
	Option.getOrThrow(Array.findFirst(board.edges, item => item.id === id))

const label = ({
	text,
	x,
	y,
	style,
}: {
	readonly text: string
	readonly x: number
	readonly y: number
	readonly style: TextStyleOptions
}) => {
	const value = new Text({
		text,
		style: { fontFamily: "system-ui", fontSize: 13, fill: "#17313d", ...style },
	})

	value.anchor.set(0.5)
	value.position.set(x, y)

	return value
}

const numberToken = (number: number) => {
	const node = new Container()
	const ink = number === 6 || number === 8 ? "#ad382b" : "#30342b"
	const pips = 6 - Math.abs(7 - number)
	const graphics = new Graphics()
	graphics.circle(0, 2, 20).fill({ color: "#172d24", alpha: 0.25 })
	graphics.circle(0, 0, 20).fill("#f3e5bd").stroke({ color: "#b39a63", width: 1.5 })
	graphics.circle(0, 0, 17).stroke({ color: "#d5bd86", width: 0.7 })

	for (let i = 0; i < pips; i++) graphics.circle((i - (pips - 1) / 2) * 4.8, 12, 1.5).fill(ink)
	node.addChild(
		graphics,
		label({
			text: String(number),
			x: 0,
			y: -3,
			style: { fontSize: 25, fill: ink, fontFamily: "Georgia, serif", fontWeight: "bold" },
		}),
	)

	return node
}

const topology = (board: Board) => {
	const node = new Container({ label: "topology" })
	const lines = new Graphics()

	for (const item of board.edges) {
		const [a, b] = item.vertices
		const p = vertex(board, a)
		const q = vertex(board, b)
		const distance = Math.hypot(q.x - p.x, q.y - p.y)

		for (let start = 0; start < distance; start += 9) {
			const end = Math.min(start + 5, distance)
			lines.moveTo(p.x + ((q.x - p.x) * start) / distance, p.y + ((q.y - p.y) * start) / distance)
			lines.lineTo(p.x + ((q.x - p.x) * end) / distance, p.y + ((q.y - p.y) * end) / distance)
		}
	}

	lines.stroke({ color: "#f9f1c6", width: 3 })

	for (const item of board.vertices) {
		const p = project(item.point)
		lines.circle(p.x, p.y, 4).fill("#113f54").stroke({ color: "#fff8dc", width: 2 })
	}

	node.addChild(lines)

	return node
}

interface SceneTextures {
	readonly tileTextures: Record<Board["hexes"][number]["face"]["terrain"], Texture>
	readonly pieceTextures: PieceTextures
	readonly attempted: (attempt: BoardAttempt) => void
	readonly robberTexture: Texture
}

export const makeBoardScene = ({
	tileTextures,
	robberTexture,
	pieceTextures,
	attempted,
}: SceneTextures) => {
	const root = new Container()
	const frame = root.addChild(new Container())
	const tileLayer = root.addChild(new Container())
	const portLayer = root.addChild(new Container())
	const topologyLayer = root.addChild(new Container())
	const effects = root.addChild(new Container())
	const robber = root.addChild(new Sprite(robberTexture))
	robber.label = "robber"
	robber.anchor.set(0.5)
	robber.width = 60
	robber.height = 60

	const tiles = MutableHashMap.empty<
		HexId,
		{
			readonly node: Container
			readonly sprite: Sprite
			readonly numbers: Container
			hex: Board["hexes"][number]
		}
	>()

	const ports = MutableHashMap.empty<
		PortId,
		{ readonly node: Container; readonly port: Board["ports"][number] }
	>()

	const pieces = makePieceScene({ textures: pieceTextures, attempted })
	root.addChild(pieces.root)

	let previous: Option.Option<Board> = Option.none()

	const present = (board: Board, isTopologyVisible: boolean, presentation: Pieces) => {
		const geometryChanged =
			Option.isNone(previous) ||
			!verticesEqual(previous.value.vertices, board.vertices) ||
			!edgesEqual(previous.value.edges, board.edges) ||
			!hexesEqual(previous.value.hexes, board.hexes)

		if (
			geometryChanged ||
			Option.isNone(previous) ||
			!coastEqual(previous.value.coast, board.coast) ||
			!framesEqual(previous.value.frames, board.frames)
		) {
			for (const child of frame.removeChildren()) child.destroy({ children: true })

			const coast = Array.map(board.coast, id => {
				const [a, b] = edge(board, id).vertices
				const p = vertex(board, a)
				const q = vertex(board, b)

				return { x: ((p.x + q.x) / 2) * 1.23, y: ((p.y + q.y) / 2) * 1.23 }
			})

			const sea = new Graphics({ label: "sea-frame" })
			sea
				.poly(
					Array.flatMap(coast, p => [p.x, p.y]),
					true,
				)
				.fill("#113f54")
				.stroke({ color: "#0b3043", width: 20, join: "round" })
			sea
				.poly(
					Array.flatMap(coast, p => [p.x, p.y]),
					true,
				)
				.stroke({ color: "#6995a2", alpha: 0.4, width: 1.5, join: "round" })

			for (const frame of board.frames) {
				// Generated frames contain coast edges from this board; missing IDs mean corrupt topology.
				const p = Array.getUnsafe(coast, board.coast.indexOf(Array.getUnsafe(frame.coast, 0)))
				sea
					.moveTo(p.x * 0.93, p.y * 0.93)
					.lineTo(p.x * 1.025, p.y * 1.025)
					.stroke({ color: "#7ca1ad", alpha: 0.35, width: 2 })
			}

			frame.addChild(sea)
		}

		for (const [id, tile] of tiles)
			if (!Array.some(board.hexes, hex => hex.id === id)) {
				tile.node.destroy({ children: true })
				MutableHashMap.remove(tiles, id)
			}

		for (const hex of board.hexes) {
			const tile = tiles.pipe(
				MutableHashMap.get(hex.id),
				Option.getOrElse(() => {
					const node = tileLayer.addChild(new Container({ label: hex.id }))
					const sprite = node.addChild(new Sprite(tileTextures[hex.face.terrain]))
					sprite.anchor.set(0.5)
					sprite.width = 120
					sprite.height = 120
					const numbers = node.addChild(new Container())

					if ("number" in hex.face) numbers.addChild(numberToken(hex.face.number))
					const created = { node, sprite, numbers, hex }
					MutableHashMap.set(tiles, hex.id, created)

					return created
				}),
			)

			const position = hexCenter(hex)
			tile.node.position.set(position.x, position.y)

			if (tile.hex.face.terrain !== hex.face.terrain)
				tile.sprite.texture = tileTextures[hex.face.terrain]
			const oldNumber = "number" in tile.hex.face ? tile.hex.face.number : 0
			const newNumber = "number" in hex.face ? hex.face.number : 0

			if (oldNumber !== newNumber) {
				for (const child of tile.numbers.removeChildren()) child.destroy({ children: true })

				if (newNumber !== 0) tile.numbers.addChild(numberToken(newNumber))
			}

			tile.hex = hex

			if (hex.id === presentation.robber) robber.position.copyFrom(tile.node.position)
		}

		robber.visible = MutableHashMap.has(tiles, presentation.robber)

		for (const [id, port] of ports)
			if (!Array.some(board.ports, item => item.id === id)) {
				port.node.destroy({ children: true })
				MutableHashMap.remove(ports, id)
			}

		for (const port of board.ports) {
			const existing = MutableHashMap.get(ports, port.id)

			if (Option.isSome(existing) && portsEqual(existing.value.port, port) && !geometryChanged)
				continue
			const node = Option.isSome(existing) ? existing.value.node : new Container({ label: port.id })

			for (const child of node.removeChildren()) child.destroy({ children: true })
			const [a, b] = edge(board, port.edge).vertices
			const p = vertex(board, a)
			const q = vertex(board, b)
			const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }
			const length = Math.hypot(mid.x, mid.y)
			const dx = mid.x / length
			const dy = mid.y / length
			const x = mid.x + dx * 44
			const y = mid.y + dy * 44
			const graphics = new Graphics()

			for (const point of [p, q])
				graphics
					.moveTo(point.x, point.y)
					.lineTo(point.x + dx * 25, point.y + dy * 25)
					.stroke({ color: "#c5ae7a", width: 6, cap: "round" })
			graphics.circle(x, y, 21).fill("#efe0b9").stroke({ color: "#b99b5e", width: 2 })
			node.addChild(
				graphics,
				label({
					text: `${port.trade.ratio}:1`,
					x,
					y: y - 5,
					style: { fontSize: 13, fontWeight: "bold" },
				}),
				label({
					text: port.trade.kind === "generic" ? "Any" : port.trade.resource,
					x,
					y: y + 8,
					style: { fontSize: 8 },
				}),
			)
			portLayer.addChild(node)
			MutableHashMap.set(ports, port.id, { port, node })
		}

		if (geometryChanged) {
			for (const child of topologyLayer.removeChildren()) child.destroy({ children: true })
			topologyLayer.addChild(topology(board))
		}

		topologyLayer.visible = isTopologyVisible
		pieces.present(board, presentation, id => vertex(board, id), geometryChanged)
		previous = Option.some(board)
	}

	return { root, tiles, ports, robber, effects, pieces, present }
}
