import type { Board, EdgeId, VertexId } from "@settle/game-model"
import { Array, Option, Schema } from "effect"
import { Circle, Container, Graphics, Rectangle, Sprite, Text, type Texture } from "pixi.js"
import { hexCenter } from "./board-geometry"
import { Pieces, type BoardAttempt } from "./board-renderer"
import { targetOf } from "./session-view"

const targetsEqual = Schema.toEquivalence(Pieces.fields.targets)

export type PieceTextures = Record<
	Pieces["seats"][number]["color"],
	{
		readonly settlement: Texture
		readonly road: Texture
		readonly city: Texture
	}
>

export const makePieceScene = ({
	textures,
	attempted,
}: {
	readonly textures: PieceTextures
	readonly attempted: (attempt: BoardAttempt) => void
}) => {
	const root = new Container({ label: "pieces" })
	const roads = root.addChild(new Container<Sprite>({ label: "roads" }))
	const buildings = root.addChild(new Container<Sprite>({ label: "buildings" }))
	const targets = root.addChild(new Container({ label: "legal-targets" }))
	let previous: Option.Option<Pieces> = Option.none()

	let gesture: Option.Option<{
		readonly pointer: number
		readonly target: Graphics
		readonly attempt: BoardAttempt
	}> = Option.none()

	const cancel = () => {
		gesture = Option.none()
	}

	const present = (
		board: Board,
		pieces: Pieces,
		point: (id: VertexId) => { x: number; y: number },
		geometryChanged: boolean,
	) => {
		if (Option.isSome(previous) && previous.value.generation !== pieces.generation) {
			for (const child of roads.removeChildren()) child.destroy()

			for (const child of buildings.removeChildren()) child.destroy()
		}

		const color = (seat: Pieces["seats"][number]["id"]) =>
			// Engine projections include every piece owner; absence means a mismatched projection.
			Option.getOrThrow(Array.findFirst(pieces.seats, item => item.id === seat)).color

		const sync = (
			layer: Container<Sprite>,
			pieces: ReadonlyArray<{
				readonly id: string
				readonly texture: Texture
				readonly x: number
				readonly y: number
				readonly angle: number
				readonly kind: "road" | "settlement" | "city"
			}>,
		) => {
			for (const sprite of Array.copy(layer.children))
				if (!Array.some(pieces, piece => piece.id === sprite.label)) sprite.destroy()

			for (const piece of pieces) {
				const sprite = Option.getOrElse(
					Array.findFirst(layer.children, child => child.label === piece.id),
					() => {
						const value = layer.addChild(new Sprite({ texture: piece.texture, label: piece.id }))

						return value
					},
				)

				sprite.anchor.set(
					piece.kind === "road" ? 41 / 92 : 40 / 92,
					piece.kind === "road" ? 48 / 76 : 46 / 76,
				)
				sprite.scale.set(piece.kind === "road" ? 0.36 : piece.kind === "city" ? 0.3 : 0.33)

				if (sprite.texture !== piece.texture) sprite.texture = piece.texture

				if (sprite.x !== piece.x || sprite.y !== piece.y) sprite.position.set(piece.x, piece.y)

				if (sprite.rotation !== piece.angle) sprite.rotation = piece.angle
			}
		}

		const edgePoints = (id: EdgeId) => {
			// Engine road targets and owned roads reference this board; absence means corrupt topology.
			const edge = Option.getOrThrow(Array.findFirst(board.edges, edge => edge.id === id))
			const a = point(edge.vertices[0])
			const b = point(edge.vertices[1])

			return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, angle: Math.atan2(b.y - a.y, b.x - a.x) }
		}

		sync(
			roads,
			Array.map(pieces.roads, piece => ({
				id: piece.edge,
				kind: "road",
				texture: textures[color(piece.seat)].road,
				...edgePoints(piece.edge),
			})),
		)
		sync(
			buildings,
			Array.map(pieces.buildings, piece => ({
				id: piece.vertex,
				kind: piece.kind,
				texture: textures[color(piece.seat)][piece.kind],
				...point(piece.vertex),
				angle: 0,
			})),
		)
		const targetsSnapshot = pieces.targets

		const sameStage =
			Option.isSome(previous) &&
			previous.value.generation === pieces.generation &&
			targetsEqual(previous.value.targets, targetsSnapshot)

		if (!geometryChanged && sameStage) return
		cancel()

		for (const child of targets.removeChildren()) child.destroy({ children: true })
		previous = Option.some(pieces)

		const add = (attempt: BoardAttempt, position: { x: number; y: number; angle: number }) => {
			const placement = targetOf(attempt)

			const target = targets.addChild(
				new Graphics({
					label:
						placement.kind === "hex"
							? placement.hex
							: placement.kind !== "road"
								? placement.vertex
								: placement.edge,
				}),
			)

			target.position.set(position.x, position.y)
			target.rotation = position.angle

			if (placement.kind !== "road") {
				target
					.circle(0, 0, 6)
					.fill({ color: 0xfff8dc, alpha: 0.8 })
					.stroke({ color: 0x17313d, width: 1.5 })
				target.hitArea = new Circle(0, 0, 16)
			} else {
				target
					.roundRect(-17, -4, 34, 8, 4)
					.fill({ color: 0xfff8dc, alpha: 0.85 })
					.stroke({ color: 0x17313d, width: 1.5 })
				target.hitArea = new Rectangle(-22, -12, 44, 24)
			}

			// Engine targets belong to this board; a missing marker ID means mismatched projections.
			const marker =
				placement.kind === "hex"
					? `H${Option.getOrThrow(Array.findFirstIndex(board.hexes, hex => hex.id === placement.hex)) + 1}`
					: placement.kind !== "road"
						? `V${Option.getOrThrow(Array.findFirstIndex(board.vertices, item => item.id === placement.vertex)) + 1}`
						: `E${Option.getOrThrow(Array.findFirstIndex(board.edges, item => item.id === placement.edge)) + 1}`

			const label = target.addChild(
				new Text({
					text: marker,
					style: {
						fontFamily: "system-ui",
						fontSize: 8,
						fontWeight: "bold",
						fill: 0x17313d,
						stroke: { color: 0xfff8dc, width: 2 },
					},
				}),
			)

			label.anchor.set(0.5, 1)
			label.y = -7
			label.rotation = -position.angle
			label.eventMode = "none"
			target.eventMode = "static"
			target.cursor = "pointer"
			target.on("pointerdown", event => {
				if (event.button !== 0) return
				gesture = Option.some({ pointer: event.pointerId, target, attempt })
			})
			target.on("pointerup", event => {
				if (event.button !== 0) return
				const captured = gesture
				cancel()

				if (
					Option.isSome(captured) &&
					captured.value.pointer === event.pointerId &&
					captured.value.target === target
				)
					attempted(captured.value.attempt)
			})
			target.on("pointerupoutside", cancel)
			target.on("pointercancel", cancel)
		}

		for (const attempt of pieces.targets) {
			const target = targetOf(attempt)
			add(
				attempt,
				target.kind === "road"
					? edgePoints(target.edge)
					: target.kind === "hex"
						? (() => {
								// Engine robber targets reference this board; absence means mismatched projections.
								const hex = Option.getOrThrow(
									Array.findFirst(board.hexes, hex => hex.id === target.hex),
								)

								return {
									...hexCenter(hex),
									angle: 0,
								}
							})()
						: { ...point(target.vertex), angle: 0 },
			)
		}
	}

	return { root, roads, buildings, targets, present, cancel }
}
