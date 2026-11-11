import type { Board, EdgeId, VertexId } from "@settle/game-model"
import { SetupView, type SetupAttempt } from "@settle/game-engine"
import { Array, Option, Schema } from "effect"
import { Circle, Container, Graphics, Rectangle, Sprite, Text, type Texture } from "pixi.js"

const progressEqual = Schema.toEquivalence(SetupView.fields.progress)

export type PieceTextures = Record<
	SetupView["seats"][number]["color"],
	{
		readonly settlement: Texture
		readonly road: Texture
		readonly city: Texture
	}
>

export const makeSetupScene = ({
	textures,
	attempted,
}: {
	readonly textures: PieceTextures
	readonly attempted: (attempt: SetupAttempt) => void
}) => {
	const root = new Container({ label: "setup" })
	const roads = root.addChild(new Container<Sprite>({ label: "roads" }))
	const settlements = root.addChild(new Container<Sprite>({ label: "settlements" }))
	const targets = root.addChild(new Container({ label: "legal-targets" }))
	let previous: Option.Option<SetupView> = Option.none()

	let gesture: Option.Option<{
		readonly pointer: number
		readonly target: Graphics
		readonly attempt: SetupAttempt
	}> = Option.none()

	const cancel = () => {
		gesture = Option.none()
	}

	const present = (
		board: Board,
		setup: SetupView,
		point: (id: VertexId) => { x: number; y: number },
		geometryChanged: boolean,
	) => {
		const color = (seat: SetupAttempt["seat"]) =>
			Option.getOrThrow(Array.findFirst(setup.seats, item => item.id === seat)).color

		const sync = (
			layer: Container<Sprite>,
			pieces: ReadonlyArray<{
				readonly id: string
				readonly texture: Texture
				readonly x: number
				readonly y: number
				readonly angle: number
			}>,
			kind: "road" | "settlement",
		) => {
			for (const sprite of Array.copy(layer.children))
				if (!Array.some(pieces, piece => piece.id === sprite.label)) sprite.destroy()

			for (const piece of pieces) {
				const sprite = Option.getOrElse(
					Array.findFirst(layer.children, child => child.label === piece.id),
					() => {
						const value = layer.addChild(new Sprite({ texture: piece.texture, label: piece.id }))
						value.anchor.set(
							kind === "road" ? 41 / 92 : 40 / 92,
							kind === "road" ? 48 / 76 : 46 / 76,
						)
						value.scale.set(kind === "road" ? 0.36 : 0.33)

						return value
					},
				)

				if (sprite.texture !== piece.texture) sprite.texture = piece.texture

				if (sprite.x !== piece.x || sprite.y !== piece.y) sprite.position.set(piece.x, piece.y)

				if (sprite.rotation !== piece.angle) sprite.rotation = piece.angle
			}
		}

		const edgePoints = (id: EdgeId) => {
			const edge = Option.getOrThrow(Array.findFirst(board.edges, edge => edge.id === id))
			const a = point(edge.vertices[0])
			const b = point(edge.vertices[1])

			return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, angle: Math.atan2(b.y - a.y, b.x - a.x) }
		}

		sync(
			roads,
			Array.map(setup.roads, piece => ({
				id: piece.edge,
				texture: textures[color(piece.seat)].road,
				...edgePoints(piece.edge),
			})),
			"road",
		)
		sync(
			settlements,
			Array.map(setup.settlements, piece => ({
				id: piece.vertex,
				texture: textures[color(piece.seat)].settlement,
				...point(piece.vertex),
				angle: 0,
			})),
			"settlement",
		)
		const progress = setup.progress

		const sameStage =
			Option.isSome(previous) &&
			previous.value.generation === setup.generation &&
			progressEqual(previous.value.progress, progress)

		if (!geometryChanged && sameStage) return
		cancel()

		for (const child of targets.removeChildren()) child.destroy({ children: true })
		previous = Option.some(setup)

		if (progress.kind === "complete") return

		const add = (attempt: SetupAttempt, position: { x: number; y: number; angle: number }) => {
			const target = targets.addChild(
				new Graphics({
					label:
						attempt.placement.kind === "settlement"
							? attempt.placement.vertex
							: attempt.placement.edge,
				}),
			)

			target.position.set(position.x, position.y)
			target.rotation = position.angle

			if (attempt.placement.kind === "settlement") {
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

			const placement = attempt.placement

			const marker =
				placement.kind === "settlement"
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

		if (progress.kind === "settlement")
			for (const id of progress.legalVertices)
				add(
					{
						expected: progress.expected,
						seat: progress.seat,
						placement: { kind: "settlement", vertex: id },
					},
					{ ...point(id), angle: 0 },
				)
		else
			for (const id of progress.legalEdges)
				add(
					{
						expected: progress.expected,
						seat: progress.seat,
						placement: { kind: "road", edge: id },
					},
					edgePoints(id),
				)
	}

	return { root, roads, settlements, targets, present, cancel }
}
