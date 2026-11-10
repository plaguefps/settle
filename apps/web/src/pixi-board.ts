import type { Board, LatticePoint, VertexId, EdgeId } from "@settle/game-model"
import type { TextStyleOptions } from "pixi.js"
import { Array, Effect, Layer, Option } from "effect"
import { Application, Container, Graphics, Sprite, Text, Texture } from "pixi.js"
import { robberSvg } from "./art"
import { BoardRenderer, BoardRenderError, type BoardProjection } from "./board-renderer"
import { terrainSvg } from "./terrain"

const radius = 58

const project = (point: LatticePoint) => ({
	x: (Math.sqrt(3) / 2) * radius * point.x,
	y: (radius / 2) * point.y,
})

const vertex = (board: Board, id: VertexId) =>
	project(Option.getOrThrow(Array.findFirst(board.vertices, item => item.id === id)).point)

const edge = (board: Board, id: EdgeId) =>
	Option.getOrThrow(Array.findFirst(board.edges, item => item.id === id))

const failed = (cause: unknown) =>
	BoardRenderError.make({
		message: "The board could not be rendered. Try reloading the page.",
		cause,
	})

const texture = (svg: string) =>
	Effect.acquireRelease(
		Effect.gen(function* () {
			const image = new Image()
			image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

			yield* Effect.tryPromise({ try: () => image.decode(), catch: failed })

			return yield* Effect.try({ try: () => Texture.from(image), catch: failed })
		}),
		value => Effect.sync(() => value.destroy(true)),
	)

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

export const layer = (host: HTMLElement) =>
	Layer.effect(
		BoardRenderer,
		Effect.gen(function* () {
			const app = yield* Effect.acquireRelease(
				Effect.gen(function* () {
					const application = new Application()

					yield* Effect.tryPromise({
						try: () =>
							application.init({
								autoStart: false,
								sharedTicker: false,
								backgroundAlpha: 0,
								antialias: true,
								resolution: Math.min(window.devicePixelRatio, 2),
								autoDensity: true,
								preference: "webgl",
							}),
						catch: failed,
					}).pipe(
						Effect.tapError(() =>
							Effect.sync(() => {
								if (Option.isSome(Option.fromNullishOr(application.renderer)))
									application.destroy(true, { children: true })
								else application.stage.destroy({ children: true })
							}),
						),
					)

					return application
				}),
				application => Effect.sync(() => application.destroy(true, { children: true })),
			)

			const tileTextures = yield* Effect.all({
				forest: texture(terrainSvg("forest")),
				pasture: texture(terrainSvg("pasture")),
				fields: texture(terrainSvg("fields")),
				hills: texture(terrainSvg("hills")),
				mountains: texture(terrainSvg("mountains")),
				desert: texture(terrainSvg("desert")),
			})

			const robberTexture = yield* texture(robberSvg())
			const root = new Container()
			app.stage.addChild(root)
			app.canvas.setAttribute("aria-hidden", "true")
			host.appendChild(app.canvas)

			let current: Option.Option<{ readonly board: Board; readonly overlay: Container }> =
				Option.none()

			const resize = () => {
				const { width, height } = host.getBoundingClientRect()

				if (width <= 0 || height <= 0) return
				app.renderer.resize(width, height)
				root.scale.set(Math.min(width / 720, height / 660))
				root.position.set(width / 2, height / 2)
				app.render()
			}

			const observer = yield* Effect.acquireRelease(
				Effect.sync(() => new ResizeObserver(resize)),
				value => Effect.sync(() => value.disconnect()),
			)

			observer.observe(host)
			resize()

			const present = Effect.fn("BoardRenderer.present")((projection: BoardProjection) =>
				Effect.try({
					try: () => {
						const { board, isTopologyVisible } = projection

						if (Option.isSome(current) && current.value.board === board) {
							current.value.overlay.visible = isTopologyVisible
							app.render()

							return
						}

						for (const child of root.removeChildren()) child.destroy({ children: true })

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
							const p = Array.getUnsafe(coast, board.coast.indexOf(Array.getUnsafe(frame.coast, 0)))
							sea
								.moveTo(p.x * 0.93, p.y * 0.93)
								.lineTo(p.x * 1.025, p.y * 1.025)
								.stroke({ color: "#7ca1ad", alpha: 0.35, width: 2 })
						}

						root.addChild(sea)

						for (const hex of board.hexes) {
							const position = project({ x: 2 * hex.axial.q + hex.axial.r, y: 3 * hex.axial.r })
							const tile = new Container({ label: hex.id })
							tile.position.set(position.x, position.y)
							const sprite = new Sprite(tileTextures[hex.face.terrain])
							sprite.anchor.set(0.5)
							sprite.width = 120
							sprite.height = 120
							tile.addChild(sprite)

							if ("number" in hex.face) tile.addChild(numberToken(hex.face.number))

							if (hex.id === board.robber) {
								const robber = new Sprite(robberTexture)
								robber.anchor.set(0.5)
								robber.width = 60
								robber.height = 60
								robber.label = "robber"
								tile.addChild(robber)
							}

							root.addChild(tile)
						}

						for (const port of board.ports) {
							const node = new Container({ label: port.id })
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
							root.addChild(node)
						}

						const overlay = topology(board)
						overlay.visible = isTopologyVisible
						root.addChild(overlay)
						current = Option.some({ board, overlay })
						resize()
					},
					catch: failed,
				}),
			)

			return BoardRenderer.of({ present })
		}),
	)
