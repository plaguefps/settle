import type { Pieces } from "./board-renderer"
import type { Board, EdgeId, VertexId } from "@settle/game-model"
import { Array, Option } from "effect"
import { Container, Sprite, type Texture } from "pixi.js"

export type PieceTextures = Record<
	Pieces["seats"][number]["color"],
	{
		readonly settlement: Texture
		readonly road: Texture
		readonly city: Texture
	}
>

export const makePieceScene = ({ textures }: { readonly textures: PieceTextures }) => {
	const root = new Container({ label: "pieces" })
	const roads = root.addChild(new Container<Sprite>({ label: "roads" }))
	const buildings = root.addChild(new Container<Sprite>({ label: "buildings" }))
	let previous: Option.Option<Pieces> = Option.none()

	const present = (
		board: Board,
		pieces: Pieces,
		point: (id: VertexId) => { x: number; y: number },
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
			// Owned roads reference this board; absence means corrupt topology.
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
		previous = Option.some(pieces)
	}

	return { root, roads, buildings, present }
}
