import { Effect } from "effect"
import { Texture } from "pixi.js"
import { pieceColors } from "./art"
import { BoardRenderError } from "./board-renderer"
import { pieceSvg } from "./piece-art"

const failed = (cause: unknown) =>
	BoardRenderError.make({
		message: "The board could not be rendered. Try reloading the page.",
		cause,
	})

export const acquireTexture = (svg: string) =>
	Effect.acquireRelease(
		Effect.gen(function* () {
			const image = new Image()
			image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

			yield* Effect.tryPromise({ try: () => image.decode(), catch: failed })

			return yield* Effect.try({ try: () => Texture.from(image), catch: failed })
		}),
		value => Effect.sync(() => value.destroy(true)),
	)

const pieces = (color: string) =>
	Effect.all(
		{
			road: acquireTexture(pieceSvg({ kind: "road", color })),
			settlement: acquireTexture(pieceSvg({ kind: "settlement", color })),
			city: acquireTexture(pieceSvg({ kind: "city", color })),
		},
		{ concurrency: 1 },
	)

export const acquirePieceTextures = Effect.all(
	{
		red: pieces(pieceColors.red),
		blue: pieces(pieceColors.blue),
		orange: pieces(pieceColors.orange),
		white: pieces(pieceColors.white),
	},
	{ concurrency: 1 },
)
